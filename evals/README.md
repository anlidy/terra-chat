# RAG 检索评测

> **状态** 维护中 · **范围** 检索、排序和答案评测 · **最后核验** 2026-12-28

评测分开看三个问题。找到了正确的文档吗？返回的段落里有证据吗？资料里没有答案时，检索还会返回多少无关内容？

检索结果按预先标注的文档、页码和原文判定。只有显式开启[答案评测](#答案评测)后，才会请求模型生成回答，再由评分模型检查证据是否充分、结论是否正确、要点是否完整。

## 快速开始

在仓库根目录运行下面两条命令，用固定样本验证指标计算和报告生成。整个过程不依赖数据库和外部模型。

```bash
pnpm test:unit
pnpm eval:rag:smoke
```

报告写入 `evals/results/smoke-latest.json` 和 `evals/results/smoke-latest.md`。生成的报告不会提交到 Git。想先看看如何选阈值，可以直接读[一组 20 题的历史回放](#离线回放重排阈值)。

## 可选的本地 PostgreSQL 集成测试

准备一个启用了 pgvector 的本机测试库。测试在独立进程中使用临时表和合成向量，无需应用表、迁移或模型密钥。连接地址只允许 `127.0.0.1`，不能带查询参数，库名必须与 `RAG_TEST_DB` 完全一致。未设置 `RAG_TEST_POSTGRES_URL` 时直接跳过，不会读取应用的 `POSTGRES_URL`。

```bash
RAG_TEST_DB=terra_test \
RAG_TEST_POSTGRES_URL=postgres://127.0.0.1:5432/terra_test \
node --import tsx --conditions=react-server evals/integration/retrieval-postgres.test.ts
```

测试还会用 `inet_server_addr()` 检查数据库服务端的地址。通过 Docker 网桥转发端口时，客户端看到的是回环地址，服务端看到的可能是网桥地址。为此，[持续集成工作流](../.github/workflows/playwright.yml)让容器共用宿主机网络，并将 PostgreSQL 的监听地址限制在 `127.0.0.1:55432`。

测试覆盖项目和对话同时引用一份文档、权限过滤、无向量文本、单路及双路查询失败。取消测试先用第二个连接确认慢查询已启动，再分别验证主动取消和 8 秒超时，最后用原连接复查检索。断开连接后 PostgreSQL 自动清除临时表。`pnpm test:unit` 不会执行这组测试。

## 分层真实评测

先运行预检，查看题目、文档数量和待执行的检索组合。`--dry-run` 不连接数据库，也不下载语料或调用外部接口。

```bash
pnpm eval:rag:real -- --dry-run
pnpm eval:rag:full -- --dry-run
```

样本按[固定清单](profiles/)选取，便于在不同版本间复现。项目场景在两组中相同，含中英文各 5 题。

| 数据集 | 快速评测 | 完整评测 |
| --- | --- | --- |
| FinanceBench 英文财报 | 5 题，4 份 PDF | 35 题，22 份 PDF |
| RGB 中文问答 | 5 题，25 份文本 | 30 题，125 份文本 |
| 项目场景 | 10 题，4 份文本 | 10 题，4 份文本 |
| 合计 | 20 题，33 份文档 | 75 题，151 份文档 |

完整评测包含英文 40 题、中文 35 题。三类语料共用应用自己的分片、向量化、写库和检索流程。TXT 在本地解码，PDF、DOCX、XLSX 和 PPTX 由 LlamaCloud 解析。

### 运行前的准备

**真实评测会执行数据库迁移，并可能产生外部服务费用。** 请先在 `.env.local` 中核对以下配置。

| 配置 | 何时需要 |
| --- | --- |
| `POSTGRES_URL` | 真实评测使用的独立测试库 |
| `ZHIPU_API_KEY` | 导入文档或运行含向量检索的策略 |
| `LLAMA_CLOUD_API_KEY` | 导入英文财报时用于解析 PDF |
| `ALIYUN_RERANK_API_KEY`、`ALIYUN_RERANK_BASE_URL` | 使用百炼远程重排时需同时配置 |

日常开发可以只跑快速评测，默认使用混合检索，关闭重排。

```bash
pnpm eval:rag:real
```

完整评测会在三个数据集上分别运行向量检索、全文检索、混合检索、混合检索加重排，共 12 组。

```bash
pnpm eval:rag:full
```

报告保存在 `evals/results/`。文件名由数据集、样本范围、检索策略和重排开关决定，以 `-latest.json` 或 `-latest.md` 结尾。同一组合重复运行会覆盖旧报告，做回归对比前请先复制一份。

### 常用参数

- `--profile` 选择 `quick`（默认）或 `full`，决定样本范围。
- `--dataset` 可选 `en`、`zh`、`project`，默认 `all` 表示全部数据集。
- `--strategies` 支持 `vector`、`lexical`、`hybrid` 和 `hybrid-rerank`。多个值用逗号分隔，传 `all` 运行四种策略，默认只运行 `hybrid`。
- `--refresh` 重新获取上游问题和语料，跳过本地已有且非空的 PDF。
- `--repeat=<n>` 指定每题计时次数，默认为 1。每组评测开始前会先做一次不计时的预热查询。
- `--min-rerank-score=<0-1>` 在检索时过滤低分片段。若要比较不同阈值，请先省略这个参数，保留完整的重排分数。
- `--answer-model=<provider-id>/<model-id>` 开启[答案评测](#答案评测)。可再用 `--judge-model=<provider-id>/<model-id>` 指定独立评分模型。

### 复用已导入的文档

调整检索策略时，可以先用 `--ingest-only` 只导入文档，保留生成的评测对话，再用 `--reuse-chat` 指定该对话。这样无需反复解析文档和生成文档向量。两个参数不能同时使用。

```bash
# 首次导入。如需完整语料，可在命令后追加 -- --profile=full --dataset=all
pnpm eval:rag:ingest

# 将上一条命令打印的对话编号粘贴到提示符后
read -r -p '评测对话编号 ' EVAL_CHAT_ID
pnpm eval:rag:real -- \
  --reuse-chat="${EVAL_CHAT_ID:?请先填写评测对话编号}" \
  --profile=quick \
  --dataset=all \
  --strategies=vector,lexical,hybrid
```

复用时，程序逐份检查文档的就绪状态和文件指纹。文件内容、处理版本或向量配置有变化，就会拒绝复用。检索只在本次选定的文档编号内进行，题集和语料的哈希值也只按本次选中的内容计算。因此可以在导入了完整语料的对话里跑快速评测。

默认情况下，无论运行成功还是失败，程序都会尝试清理新建的临时用户、对话、文档和片段。`--keep-data` 和 `--ingest-only` 会保留数据。复用的对话也不会自动删除。进程被强制终止时可能来不及清理，可按标题前缀 `RAG evaluation` 查找临时对话，确认不再需要后再手动清理对应的测试数据。

### 排查导入和重排问题

- 每份文档的日志分别记录解析、向量化批次、写库和总耗时。`embedding-3` 每批最多提交 64 个片段。遇到网络异常、HTTP 408、429 或 5xx 时，每批[最多请求 3 次](../lib/rag/embed.ts)，含首次请求。认证和参数错误直接失败。日志包含执行阶段、文件名、资源编号、批次和底层网络错误码。
- `pnpm eval:rag:real` 启用 Node.js 环境代理。下载语料、解析、向量化和远程重排请求会读取 `HTTP_PROXY`、`HTTPS_PROXY` 及 `NO_PROXY`。
- 未配置百炼或远程调用失败时，程序可以改用本地排序。报告中的 `rerankers` 记录实际使用的方式，包括按规则排序的 `heuristic` 和保留原序的 `identity`。若尝试过远程调用，`rerankerAttempts` 会记录 `aliyun/qwen3-rerank` 的执行结果和失败原因。

## 手工运行单组策略

如果只需要补齐本地公开数据，可以运行以下命令。安装依赖、单元测试和离线样本评测都不会触发下载。

```bash
pnpm eval:rag:download
```

下载的问题、财报和中文文本放在 Git 忽略的 `evals/data/` 目录中。以 FinanceBench 为例，将对应的 PDF 全部上传到同一个专用对话并等待处理完成。在 Bash 里运行以下命令，按提示填入对话编号。

```bash
read -r -p '评测对话编号 ' EVAL_CHAT_ID
export EVAL_CHAT_ID
pnpm eval:rag:retrieval -- \
  --cases=evals/data/normalized/financebench.jsonl \
  --corpus=evals/data/corpus/financebench \
  --evidence-page-offset=1 \
  --strategy=hybrid \
  --rerank=true
```

缺少 `EVAL_CHAT_ID`、`--cases` 或 `--corpus` 时命令会失败。`--corpus` 必须指向实际上传的完整文件或目录，程序按相对文件名和内容计算 SHA-256。单题检索失败时，程序把原因写入该题的 `error` 字段，然后继续处理下一题。

## 数据来源与使用限制

<a id="financebench" name="financebench"></a>

### 英文财报

[FinanceBench](https://github.com/patronus-ai/financebench) 公开样本包含 150 题和相应文档清单。程序按 `financebench_id` 排序，在不同的 `question_reasoning` 类型间轮流选取 30 题。另选 5 题作为无答案样本，不下载提供答案的财报。使用或再分发前请核对上游条款，保留来源和归属链接。

原始的 `evidence_page_num` 从 0 开始，LlamaCloud 解析结果从 1 开始。题目文件保留原始页码，真实评测在比较时自动加 1。手工评测英文财报时需要传入 `--evidence-page-offset=1`。

### RGB 中文数据

[RGB 中文问答](https://github.com/chen700564/RGB) 使用 CC BY-NC-SA 4.0 许可，使用时请遵守署名、非商业使用和相同方式共享的要求。

按数字编号从 `zh_refine.json` 选前 15 道事实题，从 `zh_int.json` 选前 10 道需要整合两组证据的题。每题保留 2 段正例和 3 段负例。再从 `zh_refine.json` 的后续问题中选取 5 道无答案题，不导入相应的证据段落。

<a id="project-scenarios" name="project-scenarios"></a>

### 项目场景

[项目样本](fixtures/project/)随代码一起维护，无需下载。10 道中英文问题涵盖事实查找、摘要、多文档比较、无答案问题、Markdown 表格和幻灯片内容。样本用 TXT 保存，其结果只能反映文本内容的检索效果。实际 XLSX、PPTX 的解析、页码和工作表定位需另外验证。

外部数据源地址和选择规则见[数据集清单](datasets/)。

## 规范化格式

题目使用 JSONL 格式，每行一个对象。[数据校验规则](src/schema.ts)要求题目编号唯一。可回答的问题还必须给出至少一个相关文档编号。

```typescript
type RagEvalCase = {
  id: string;
  query: string;
  expectedAnswer: string;
  relevantDocumentIds: string[];
  evidenceTexts: string[];
  evidencePages: number[];
  category: string;
  language: "en" | "zh";
  answerable: boolean;
};
```

判断片段是否相关时，先看 `resourceId` 或去掉最后一个扩展名的 `fileName` 是否匹配标注文档。来自正确文档的片段，还要匹配标注页码或证据文本。

PDF 解析后可能多出换行和表头，原文也可能被分到两个片段中。[文本匹配规则](src/evidence-match.ts)保留三种命中方式，满足任意一条即可。报告记录的规则版本是 `fuzzy-v1`。

1. 去掉标点和空格、统一大小写后，片段包含完整的证据文本。
2. 证据文本至少有 5 个词，片段覆盖其中至少 80%。英文按单词计算，中文按相邻两个汉字计算。
3. 证据中的某一句至少有 8 个词，片段覆盖这一句至少 90% 的词。

## 指标口径

假设一道题需要两份文档，各有一段证据。前 5 条结果只找到第一份文档里的证据，这道题就算命中，但证据覆盖率只有 50%。看多文档题时，两个数字要一起看。

下表对应 [JSON 报告](src/report.ts)的 `summary` 字段。前七项只统计可答题，误检率只统计无答案题。

| 指标 | 计算方式 | 报告字段 |
| --- | --- | --- |
| 文档命中率 | 前 5 条中出现任一标注文档的题目占比 | `documentRecallAtK` |
| 文档覆盖率 | 前 5 条中找到的必需文档数除以所需文档总数，按题取平均 | `goldDocumentCoverageAtK` |
| 证据命中率 | 前 5 条中至少出现一条标注证据的题目占比，每题只记 0 或 1 | `recallAtK` |
| 证据覆盖率 | 每题命中的证据文本占全部标注文本的比例，未标注文本时按页码计算 | `evidenceCoverageAtK` |
| 上下文精确率 | 前 5 条实际返回的片段中，命中证据的比例。空结果记 0 | `contextPrecisionAtK` |
| 平均倒数排名（MRR） | 首条相关结果的排名取倒数，未命中记 0，再按题取平均 | `mrr` |
| 归一化折损累计增益（NDCG） | 越靠前的相关结果权重越高。理想排序取标注证据数和实际命中数中的较大值，上限为 5 | `ndcgAtK` |
| 误检率 | 无答案题里，仍返回至少一个片段的题目占比 | `falseRetrievalRate` |

如果某组题目没有对应的分母，JSON 记为 `null`，Markdown 显示为 `—`。例如，一组全是可答题的样本没有误检率。

### 耗时和故障

- 总耗时先按题取多次检索的中位数，再将各题耗时从小到大排序，按题数乘以百分位向上取整确定名次。样本不足 20 题时，P95 就是最慢的一题。
- `stageLatencyMs` 分别记录向量化、向量查询、全文查询和重排的 P50、P95。
- `lexicalEmptyRate` 统计首次计时检索中全文查询成功但结果为空的比例。`vectorErrorCount`、`lexicalErrorCount`、`rerankErrorCount` 分别记录向量、全文和远程重排出错的题数。向量错误包括查询向量化失败。
- 在未设置阈值的远程重排评测中，`thresholdSweep` 用每道题的重排分数[回放不同阈值](#离线回放重排阈值)，统计证据命中率和误检率。

JSON 保留每道题的语言、题型、相关排名、召回数量、耗时和错误，还会记录各片段的资源编号、文件名、页码、原文预览、相关性和各阶段得分。Markdown 按语言和题型汇总，失败表列出返回片段的文件位置和分数。

两种报告都记录 Git 提交号（有未提交修改时带 `-dirty`）、题集和语料的 SHA-256、处理版本、向量模型、实际重排方式、远程调用及失败原因、相关度阈值、证据匹配规则和每题计时次数。

## 答案评测

传入 `--answer-model` 后，程序根据已有的服务商和模型配置生成回答。评分模型分别检查事实是否有原文依据、结论是否与 `expectedAnswer` 一致、回答是否遗漏要点。对于无答案题，还要检查模型能否正确拒答。

- **引用**　引用精确率用正确引用的不同文档数除以引用总次数。重复引用同一文档只算一次命中。引用召回率衡量覆盖了多少份必需文档。
- **评分模型**　省略 `--judge-model` 时默认由同一模型评分，可能偏乐观。`judgeIndependence` 会记为 `same-model`，使用不同模型时则为 `independent`。
- **用量**　报告统计输入输出用量及外部请求次数。只有回答和评分模型都具备价格配置时才会计算 `estimatedCostUsd`，否则该值为 `null`。仓库的[估算参数](src/answer-metrics.ts)目前只覆盖 DeepSeek V4 Flash。按每百万词元计算，缓存命中输入、未命中输入、输出分别取 0.0028、0.14、0.28 美元。实际费用以服务商账单为准。

答案报告写入 `evals/results/<dataset>-answer-latest.json`。同一数据集再次运行会覆盖旧报告。

## 离线回放重排阈值

用同一代码版本、检索配置和判定规则，生成未经过阈值过滤的远程重排报告。可以在快速评测时指定 `--strategies=hybrid-rerank`，不要传 `--min-rerank-score`。已有报告时，在仓库根目录执行以下命令即可。回放仅读取本地 JSON 文件，无需请求模型。

```bash
pnpm eval:rag:replay \
  evals/results/financebench-quick-hybrid-rerank-latest.json \
  evals/results/rgb-zh-quick-hybrid-rerank-latest.json \
  evals/results/project-scenarios-hybrid-rerank-latest.json
```

脚本会拒绝重复数据集、配置不一致、检索降级、缺少重排分数或已经过滤过的报告。程序先合并所有题目，再分别计算可答题的命中率和无答案题的误检率，以免直接平均不同规模数据集的百分比。

**历史示例**　2026-10-07 的评测包含 5 道英文财报题、5 道 RGB 中文题和 10 道项目场景题。每题取 Qwen3 远程重排后的前 5 个结果。下表按当时保存的相关性标记回放，原始问题和文档片段保留在本地。这组报告来自当时有未提交改动的代码版本，重新运行可能得到不同结果。

| 最低分 | 保留片段 | 其中相关 | 至少一次命中的可答题 | 仍有返回的无答案题 |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 100 | 22 | 14/17 | 3/3 |
| 0.4 | 53 | 21 | 14/17 | 2/3 |
| 0.5 | 39 | 21 | 14/17 | 0/3 |
| 0.6 | 26 | 19 | 13/17 | 0/3 |

阈值为 0.5 时，共过滤 61 段，其中 1 段相关，仍有 14 道可答题至少命中一条证据。阈值升到 0.6 后又漏掉 1 道题。样本里只有 3 道无答案题，应用仍然默认关闭阈值。片段数量的变化无法直接换算成模型费用、回答准确率或线上耗时。

## 策略对比

已经按[手工运行单组策略](#手工运行单组策略)导出 `EVAL_CHAT_ID` 后，可以在同一个 Bash 终端里固定财报题集、语料和页码偏移，分别运行四种组合。

```bash
: "${EVAL_CHAT_ID:?请先设置评测对话编号}"
financebench_args=(
  --cases=evals/data/normalized/financebench.jsonl
  --corpus=evals/data/corpus/financebench
  --evidence-page-offset=1
)
pnpm eval:rag:retrieval -- "${financebench_args[@]}" --strategy=vector --rerank=false
pnpm eval:rag:retrieval -- "${financebench_args[@]}" --strategy=lexical --rerank=false
pnpm eval:rag:retrieval -- "${financebench_args[@]}" --strategy=hybrid --rerank=false
pnpm eval:rag:retrieval -- "${financebench_args[@]}" --strategy=hybrid --rerank=true
```

四组报告独立保存。对比时用 JSON 里的 `rerankers` 核对实际使用的重排方式。离线样本、快速评测和完整评测的题目不同，分数应分别比较。

## 区分空结果和降级

全文检索没有匹配属于正常空结果。向量检索失败后由全文检索返回证据，或远程重排失败后改用本地排序，都属于降级。遇到这种情况，`errorCount` 可能是 0，`incompleteCount` 仍会记上这道题。

同一题重复检索时，质量指标和候选数量取第一次计时的结果，各阶段耗时取中位数。任意一次计时检索的故障都会保留，预热查询不参与统计。

`summary.incompleteCount` 大于 0 时，程序保留各题和各阶段的数据供排查，跳过阈值回放，写完报告后以非零状态退出。回归对比拒绝使用这类报告。若答案评测重新检索时发生降级，程序会在请求回答模型和评分模型前停止。

## 回归对比

用同一套问题、语料和证据判定规则生成两份报告。下面的示例假定基准报告仍在原位置，新报告已另存为 `/tmp/new-report.json`。

```bash
pnpm eval:rag:compare -- \
  --base=evals/results/project-scenarios-hybrid-rerank-latest.json \
  --candidate=/tmp/new-report.json \
  --tolerance=0.02
```

若质量指标恶化超过 `0.02`，比较命令以退出码 1 结束，可用于持续集成。题集、语料或匹配规则发生变化时，程序会发出警告，需先排除这些差异再判断检索效果。小样本的单次耗时波动较大，因此比较结果只列出延迟，不据此判定回归。
