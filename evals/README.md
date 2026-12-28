# RAG 检索评测

> **状态** Active · **范围** 检索、排序和答案评测 · **最后核验** 2026-12-28

`evals/` 提供无需外部服务的 smoke 验证、针对真实聊天文档语料的可重复检索基准，
以及显式启用的端到端答案评测。检索指标始终使用确定性 gold evidence；LLM judge
只用于可选的答案 faithfulness、correctness 和 completeness，不作为检索主指标。

## 快速开始

离线验证指标、fixture 和报告生成：

```bash
pnpm test:unit
pnpm eval:rag:smoke
```

smoke 报告固定写入 `evals/results/smoke-latest.json` 和
`evals/results/smoke-latest.md`。生成的报告被 Git 忽略。

## 可选的本地 PostgreSQL 集成测试

准备一个已启用 pgvector 的本机测试库。测试在独立进程中使用临时表和合成向量，不需要应用表、
迁移或模型密钥。测试库名称须与连接串中的库名完全一致，只允许 `127.0.0.1`，不接受 URL
查询参数。未设置 `RAG_TEST_POSTGRES_URL` 时直接跳过，不会使用应用的 `POSTGRES_URL`。

```bash
RAG_TEST_DB=terra_test \
RAG_TEST_POSTGRES_URL=postgres://127.0.0.1:5432/terra_test \
node --import tsx --conditions=react-server evals/integration/retrieval-postgres.test.ts
```

测试会检查服务端的 `inet_server_addr()`。Docker 网桥映射的端口可能只在客户端是回环地址。GitHub Actions 让容器使用 runner 的网络，并限制 PostgreSQL 只在 `127.0.0.1:55432` 上监听。

测试覆盖项目和会话同时引用一份文档、权限过滤、无向量文本、单路和双路 SQL 故障。
取消测试从第二个连接确认慢查询已开始，再分别验证主动取消和 8 秒超时，最后用原连接复查检索。
断开连接时 PostgreSQL 自动清除临时数据。此测试不随 `pnpm test:unit` 执行。

## 分层真实评测

`.env.local` 配置 `POSTGRES_URL`、`LLAMA_CLOUD_API_KEY`、`ZHIPU_API_KEY`、
`ALIYUN_RERANK_API_KEY` 和 `ALIYUN_RERANK_BASE_URL` 后运行：

```bash
pnpm eval:rag:real
```

默认命令运行适合日常开发的 `quick` profile：英文 FinanceBench 固定选择 5 个 case 和
4 份 PDF，中文 RGB 固定选择 5 个 case 及其 25 个正负例文本，项目场景固定选择 10 个
中英文 case 和 4 份 TXT；默认只运行 hybrid、不启用 rerank。profile 清单位于
`evals/profiles/`，选择是确定性的，不会随机漂移。报告保留在
`evals/results/`；临时 chat、resource、chunk 和用户会在成功或失败后自动清理。
每个 dataset/profile、strategy 和 rerank 组合固定写入
`<dataset>-<strategy>-latest.json` 与 `<dataset>-<strategy>-latest.md`，再次运行同一组合会
覆盖上一份报告，不会按时间戳累积文件。

发布前或定时任务运行完整中英文语料和四策略矩阵：

```bash
pnpm eval:rag:full
```

full 英文集包含 35 个 case 和 22 份 PDF；full 中文集包含 30 个 case：15 个事实题、
10 个需要两组证据的信息整合题、5 个 corpus-unanswerable 题，共 125 份正负例文本。
加上 project 中英各 5 题，full 的语言分布为 40 EN / 35 ZH。TXT 在本地解码，
PDF/DOCX/XLSX/PPTX 才调用 LlamaCloud；三类语料仍共用生产切块、Embedding、写库和
检索流程。

真实解析、Embedding 和可选远端 rerank 会产生外部 API 调用。正式执行前可做不连接
数据库、不调用外部 API 的预检：

```bash
pnpm eval:rag:real -- --dry-run
```

可选参数：

- `--profile=quick|full`：默认 `quick`；full 使用完整数据集；
- `--dataset=en|zh|project|all`：默认 `all`；分别选择 FinanceBench、RGB 中文、项目场景或全部；
- `--strategies=vector,lexical,hybrid,hybrid-rerank|all`：默认 `hybrid`；
- `--refresh`：重新拉取上游 cases 和语料，已存在的非空 PDF 不重复下载；
- `--keep-data`：运行结束后保留新建的临时用户和 chat；
- `--ingest-only`：只摄取并保留数据，日志会输出可复用的 chat ID；
- `--reuse-chat=<uuid>`：跳过解析和 Embedding，复用已 ready 的评测 chat。
- `--answer-model=<provider-id>/<model-id>`：用当前账号已配置的模型生成回答并打分，同时统计答案正确性、完整性、忠实度、引用、token、外部调用和已知模型价格下的成本。
- `--judge-model=<provider-id>/<model-id>`：用另一个模型当裁判；不传时与 answer 模型相同，报告标为 `same-model`。
- `--repeat=<n>`：每个 case 计时 n 次，延迟取中位数（默认 1）。每组运行前都会先跑一次不计时的预热查询。
- `--min-rerank-score=<0-1>`：检索时启用相关度阈值。做阈值标定时**不要**传，报告会给出阈值扫描表。

摄取与策略评测可以分开，避免每次策略调整都重新解析文档：

```bash
# 首次摄取；也可追加 --profile=full --dataset=all
pnpm eval:rag:ingest

# 使用上一条日志输出的 chat ID，只运行需要比较的策略
pnpm eval:rag:real -- \
  --reuse-chat=<uuid> \
  --profile=quick \
  --dataset=all \
  --strategies=vector,lexical,hybrid
```

复用 chat 时，runner 会确认所选文档均为 ready，并将检索限制到当前 profile 的
resource ID；因此 full chat 可以安全运行 quick profile，不会把 full 的额外文档混入
quick 结果。resource 还记录文件内容、pipeline version 和 Embedding 配置指纹；任何一项
变化都会拒绝复用，避免旧向量被标记为当前 corpus。case set 和 corpus hash 也只基于
当前选择计算。

摄取日志会按文档显示解析、Embedding 批次、写库和总耗时。Embedding-3 按官方上限
每批最多提交 64 个 chunk，并对网络错误、HTTP 408/429 和 5xx 做最多 3 次有限重试；
认证或请求参数错误会立即失败。失败日志包含当前评测阶段、文件名、resource ID、批次和
底层网络错误码，便于区分连接故障、API 拒绝与写库故障。

`eval:rag:real` 会启用 Node 的环境代理支持；设置了 `HTTP_PROXY`、`HTTPS_PROXY` 或
`NO_PROXY` 时，外部解析、Embedding、rerank 和数据下载请求会遵循这些变量。

未同时配置 `ALIYUN_RERANK_API_KEY` 和 `ALIYUN_RERANK_BASE_URL`，或远端调用失败时，
rerank 策略仍会运行；报告会同时记录 `aliyun/qwen3-rerank` 的尝试状态、失败原因和
最终使用的 `heuristic` reranker。命令中断或进程被强制终止时，`finally` 清理无法得到保证；临时
chat 标题以 `RAG evaluation` 开头，便于定位。复用 chat 和 `--ingest-only` 创建的数据
不会自动删除，需要在不再使用时手工删除对应 chat/用户。

## 手工运行单组策略

仅需补齐本地公开数据时可以运行：

```bash
pnpm eval:rag:download
```

下载不会由安装、单元测试或 smoke 命令触发。产物位于被忽略的 `evals/data/`：

- 30 个 FinanceBench 可回答样本；
- 从未下载对应语料的后续文档派生 5 个不可回答样本；
- 15 个 RGB 中文事实样本和 10 个信息整合样本，每题保留 2 个正例和 3 个负例段落；
- 从未摄取其证据的后续 RGB 问题派生 5 个中文不可回答样本；
- 所选 FinanceBench PDF 与 RGB 文本语料。

也可以将下载的评测语料手工上传到同一个聊天并等待处理完成，然后运行单组真实检索：

```bash
EVAL_CHAT_ID=<uuid> pnpm eval:rag:retrieval -- \
  --cases=evals/data/normalized/financebench.jsonl \
  --corpus=evals/data/corpus/financebench \
  --strategy=hybrid \
  --rerank=true
```

`EVAL_CHAT_ID`、`--cases` 或 `--corpus` 缺失时命令会失败，不会退回 smoke
fixture。`--corpus` 必须指向本次实际上传的完整语料文件或目录；runner 会基于相对
文件名和内容计算稳定 SHA-256。单个样本检索失败会写入该 case 的 `error`，其余样本
继续执行。

## 数据来源与使用限制

### FinanceBench

- 上游：[Patronus AI FinanceBench](https://github.com/patronus-ai/financebench)
- 使用其公开的 150-case 样本和文档清单。
- 上游仓库未发布明确的仓库级 license；使用或再分发前应核对上游条款，并保留
  来源与归属链接。
- `evidence_page_num` 在规范化数据里按上游值原样保留（**零基页码**）；LlamaCloud
  返回的页码从 1 开始，所以真实评测对英文集设置 `evidencePageOffset: 1`，在比较时
  加一。手工运行单组策略时传 `--evidence-page-offset=1`。
- 选择规则：按 `financebench_id` 排序，并跨 `question_reasoning` 轮询选取 30 题。

### RGB 中文数据

- 上游：[Retrieval-Augmented Generation Benchmark (RGB)](https://github.com/chen700564/RGB)
- 许可：CC BY-NC-SA 4.0；仅限非商业使用，要求署名并以相同方式共享。
- 事实题从 `zh_refine.json` 按数字 `id` 取前 15 题；信息整合题从 `zh_int.json`
  取前 10 题并各保留两组证据；再从 `zh_refine.json` 的后续问题派生 5 个不可回答
  样本，但不把这些问题的 source passage 加入 corpus。

### Project scenarios

- 语料和 cases 位于 `evals/fixtures/project/`，随代码版本管理，不依赖外部下载。
- 10 个中英文 case 覆盖事实、摘要、多文档比较、不可回答、Markdown 表格和 slide 结构内容。
- 语料使用 TXT 以复用本地确定性解析；这里只验证表格/幻灯片内容形态，不代表已验证真实 XLSX/PPTX 解析或页码、sheet、slide metadata。

更精确的 URL 和选择说明记录在 `evals/datasets/*.manifest.json`。

## 规范化格式

问题文件使用 JSONL，每行结构为：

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

答案样本必须至少有一个 `relevantDocumentIds`。相关结果必须先匹配 `resourceId`
或去除最终扩展名后的 `fileName`，再匹配 gold 页码**或** evidence 文本。

evidence 文本匹配（`evals/src/evidence-match.ts`，报告里记为 `fuzzy-v1`）：

1. 去掉标点空格、转小写后，evidence 是 chunk 的子串；
2. 或 chunk 覆盖 evidence 至少 80% 的词（英文按词，中文按相邻两字；evidence 少于
   5 个词时不用这一条，只认精确匹配）；
3. 或 chunk 覆盖 evidence 中某一句（至少 8 个词）的 90%。

只用第 1 条时，PDF 解析带来的换行、表格、页眉插入和切块边界会让正确的 chunk 被判成
未命中。

## 指标口径

- `Document recall@5`：前 5 个结果是否出现任一 gold 文档，不要求已命中具体证据；
- `Gold-document coverage@5`：多文档题所需 gold 文档在前 5 个结果中的覆盖比例；
- `Evidence hit rate@5 (Recall@5)`：前 5 个结果是否至少命中一条具体 gold 证据，按题记 0/1
  后取平均。严格说是命中率（Hit@5）；“找到几条 ÷ 共几条”的比例版本是下面的
  evidence coverage；
- `Evidence coverage@5`：所有 gold evidence text（无文本时使用 gold page）的覆盖比例；
- `Context precision@5`：前 5 个返回 chunk 中命中具体 gold 证据的比例；
- `MRR`：首个相关结果排名的倒数；只以可回答样本为分母。
- `NDCG@5`：前 5 个二元相关性排名的归一化折损累计增益；理想排序按
  max(gold 证据数, 实际命中数) 个相关结果计算，漏掉的证据会拉低分数；只以可回答样本为分母。
- `False-retrieval rate`：不可回答样本中返回任意结果的比例；只以不可回答样本为分母。
  不开阈值时它必然是 1。
- `Latency P50/P95`：每个 case 的检索耗时（`--repeat` 次的中位数）的 nearest-rank 百分位。
  case 少于 20 个时 P95 就是最慢的那一个，报告会给出提示。
- `Latency by Stage`：embedding、向量、全文、rerank 各阶段的 P50/P95，用来定位慢在哪一步。
- `Lexical branch empty` 记录首次计时检索中全文分支成功执行但返回空结果的比例。
- `Vector branch errors`、`Lexical branch errors`、`Reranker errors` 分别按题统计向量分支、
  全文分支和远端重排失败次数。向量分支包含查询向量化错误。
- `Rerank Threshold Sweep`：远端 rerank、未开阈值的运行里，用每题 top-k 的 rerank 分数
  回放不同阈值下的证据命中率和误检率，用来挑选 `RAG_MIN_RERANK_SCORE`。

聚合或切片没有对应分母时，指标在 JSON 中为 `null`、Markdown 中为 `—`；例如纯
answerable 切片不伪造 false-retrieval rate，纯 unanswerable 切片也不把 evidence recall
显示成 0。

JSON 报告保留每个 case 的语言、题型、相关排名、召回数量、耗时、错误，以及 top-k 的
chunk/resource、文件、页码、内容预览、gold 相关性和各阶段分数。Markdown 失败表
直接列出 top-k 文件位置与分数，并按 language/category 输出切片表，便于区分语言、
任务和语料问题。JSON 和 Markdown
还会记录 Git revision（有未提交修改时带 `-dirty`）、
case set/corpus SHA-256、pipeline version、embedding model、远端 reranker 尝试及失败原因、
实际使用过的 reranker、最小相关性阈值、evidence 匹配规则版本和每题计时次数。

启用 `--answer-model` 时会额外生成 answer JSON 报告。引用 precision 衡量已生成引用中
正确 gold 文档的比例，并对重复引用去重计功；引用 recall 衡量所需 gold 文档的覆盖。
judge 分别评分 faithfulness、与 `expectedAnswer` 的 correctness 和 completeness。
不传 `--judge-model` 时 answer 与 judge 是同一模型，报告以
`judgeIndependence: same-model` 明示其偏乐观风险；传入不同模型时记为 `independent`。只有显式登记价格的模型才计算成本；当前 DeepSeek V4 Flash 按每百万 token
缓存命中输入 USD 0.0028、未命中输入 USD 0.14、输出 USD 0.28 估算，其他模型的
`pricingUsdPerMillionTokens` 与 `estimatedCostUsd` 为 `null`，不会套用错误价格。文件固定写入
`<dataset>-answer-latest.json`，同一数据集再次运行时覆盖上一份。

## 离线回放重排阈值

先用同一代码版本、相同检索配置和判定规则，生成未设置 `RAG_MIN_RERANK_SCORE` 的远程重排报告。再在仓库根目录执行下面的命令。回放只读本地 JSON 文件，无需访问模型。

```bash
pnpm eval:rag:replay \
  evals/results/financebench-quick-hybrid-rerank-latest.json \
  evals/results/rgb-zh-quick-hybrid-rerank-latest.json \
  evals/results/project-scenarios-hybrid-rerank-latest.json
```

脚本拒绝重复数据集、配置不一致、检索降级、缺少分数或已经过滤过的报告。各数据集先逐题合并，再分别计算可答题命中和无答案题误检，避免直接平均不同规模的命中率。

**历史示例**　2026-10-07 的 FinanceBench 5 题、RGB 中文 5 题、项目场景 10 题，Top 5，使用 Qwen3 远程重排。下表按保存的相关性标记回放，原始问题和文档片段留在本地。旧报告来自当时的未提交工作树，新版本重新取数可能不同。

| 最低分 | 保留片段 | 其中相关 | 至少一次命中的可答题 | 仍有返回的无答案题 |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 100 | 22 | 14/17 | 3/3 |
| 0.4 | 53 | 21 | 14/17 | 2/3 |
| 0.5 | 39 | 21 | 14/17 | 0/3 |
| 0.6 | 26 | 19 | 13/17 | 0/3 |

0.5 过滤了 61 段，其中 1 段相关。0.6 又漏掉了 1 道题。样本中只有 3 道无答案题，应用保持默认不设阈值。保留片段数不能直接换算为 token 费用、回答准确率或线上耗时。

## 策略对比

对同一个 `EVAL_CHAT_ID` 和 cases 文件分别运行：

```bash
EVAL_CHAT_ID=<uuid> pnpm eval:rag:retrieval -- --cases=evals/data/normalized/financebench.jsonl --corpus=evals/data/corpus/financebench --strategy=vector --rerank=false
EVAL_CHAT_ID=<uuid> pnpm eval:rag:retrieval -- --cases=evals/data/normalized/financebench.jsonl --corpus=evals/data/corpus/financebench --strategy=lexical --rerank=false
EVAL_CHAT_ID=<uuid> pnpm eval:rag:retrieval -- --cases=evals/data/normalized/financebench.jsonl --corpus=evals/data/corpus/financebench --strategy=hybrid --rerank=false
EVAL_CHAT_ID=<uuid> pnpm eval:rag:retrieval -- --cases=evals/data/normalized/financebench.jsonl --corpus=evals/data/corpus/financebench --strategy=hybrid --rerank=true
```

runner 使用 dataset/profile、strategy 和 rerank 模式生成固定的 `*-latest` 文件名，
因此中英文与各策略报告相互独立，同一组合的新报告覆盖旧报告。比较时以 JSON 为机器可读基线；报告中的
`rerankers` 记录实际执行结果，包括远端失败后的回退，而不是根据
环境变量推测。不要把 quick 或 smoke 分数与 full 基线混为一组。

## 区分空结果和降级

混合检索的任一分支失败后，另一分支仍可能命中证据。远端重排失败时，本地排序也可能返回结果。
此时 `Errors` 可以是 0，但 `Failed or degraded cases` 会把这道题计入一次。
同一题重复执行时，质量指标和候选数使用第一次的结果，各阶段耗时取中位数，任意一次计时检索的
故障都会保留在诊断中。预热查询不参与统计。

`summary.incompleteCount` 大于 0 时，报告仍保留各题和阶段数据供排查，跳过重排阈值扫描。
单组评测和多策略评测写完报告后以非零状态退出。回归对比拒绝使用这类报告。
若答案评测重新检索时出现降级，则在请求回答模型和裁判模型前停止。

## 回归对比

两份报告（同一 case set）对比，质量指标下降超过容差时以退出码 1 结束，可用于 CI：

```bash
pnpm eval:rag:compare -- \
  --base=evals/results/project-scenarios-hybrid-rerank-latest.json \
  --candidate=/tmp/new-report.json \
  --tolerance=0.02
```

case set、语料或 evidence 匹配规则不同时会给出警告：分数变化可能来自数据或口径，
而不是检索本身。延迟只展示、不参与判定，小样本单次延迟波动太大。
