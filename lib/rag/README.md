# RAG 检索架构

> **状态** 维护中 · **范围** 检索、排序与原文引用 · **最后核验** 2026-12-28

## 资料直查和模型问答

「资料直查」返回文档原句。接入模型后，模型可以根据检索到的片段组织回答。两种方式都要先确定用户能读哪些文档。

- **资料直查**　`terra/reader` 通过 `POST /api/reader` 接收当前用户的单条查询，拒绝跨站请求、工具审批和模型生成请求。没有关联文档时只查内置示例。关联了文档后，只查当前对话及所属项目里已启用、已就绪的资料。全文检索最多取 16 个候选片段，再按查询词和相邻词组的重合程度排序。没有匹配时直接提示，全程无需请求外部模型。见[直查实现](../ai/reader.ts)。
- **文本入库**　对小型 UTF-8 TXT 和 Markdown 文件，在同一个 PostgreSQL 事务里保存原文片段、分词结果、文档关联和处理状态。下载时按片段编号拼回原文。同一用户上传相同内容时，只有处理版本一致才能复用已就绪的资源。纯文本和向量索引分别维护版本。
- **模型问答**　主动检索和工具检索共用同一套策略。配置 `ZHIPU_API_KEY` 后可用混合检索，缺少密钥时使用全文检索。命中的片段会作为上下文发给用户选择的模型服务。

### 引用和权限

每轮回答共用一张[引用表](citations.ts)。主动检索和工具检索找到同一个片段时，共用同一个编号。界面只给本轮已登记的 `[S1]` 等标记加链接，跳过代码中的标记。

消息里保存原文位置。用户点击引用时，`/api/chats/[id]/sources/[chunkId]` 会重新检查访问权限。移除文档的最后一个有效关联后，旧引用就不能再打开原文。历史消息里已经写出的引文仍然可见。公开分享的对话正文不附带私有文件和引用元数据。

## 检索流水线

主动检索和 `retrieveDocuments` 工具都调用 [retrieveDocumentChunks](retrieve.ts)。混合检索分三步。

1. 并行执行全文检索和查询向量化。向量生成后交给 pgvector 查询相近的片段。
2. 按片段编号去重，用倒数排名融合算法（RRF）合并两组结果。
3. 按配置决定是否重排。只有远程重排得到的相关度分数可以用来过滤低分片段。

### 中文分词

PostgreSQL 的 `simple` 配置不能按中文词语切分。应用在写入和查询时都用 [jieba-wasm 分词](search-text.ts)，交给 PostgreSQL 的是已经用空格分隔的词。

- **写入时**　`cutForSearch` 同时保留长词和其中的短词。例如「工作日」可以同时匹配「工作」和「工作日」。结果写入 `DocumentChunk.searchText`，用 `to_tsvector` 建立全文索引。
- **查询时**　`cut` 切词后将英文转为小写，去掉停用词并去重，然后取前 32 个词，用 `|` 连接并传给 `to_tsquery`。自然语言问题里的词往往分散在不同片段中，只要命中其中一部分就可以进入候选。按 PostgreSQL 原生的 `ts_rank_cd` 计算全文得分。

## 代码边界

| 模块 | 职责 |
| --- | --- |
| [检索入口](retrieve.ts) | 检查检索范围和查询文本，为内部评测保留 `chatId` 入口 |
| [混合检索](hybrid-search.ts) | 调度两路查询，记录耗时，处理故障，安排重排 |
| [排名融合](fusion.ts) | 按 `chunkId` 去重，计算 RRF 分数 |
| [重排](rerank.ts) | 保留原有检索信息，记录重排方式和分数 |
| [相关度过滤](relevance.ts) | 按远程重排分数过滤低相关片段 |
| [版本配置](config.ts) | 记录文档处理版本、向量模型和维度 |
| [文本处理](search-text.ts)与[查询构造](lexical-query.ts) | 分词、过滤停用词、构造中英文全文查询 |
| [文档解析](parse.ts) | 本地解码 TXT，其他受支持的文档通过 LlamaCloud 按页解析，页眉、页脚不进入正文 |
| [数据库查询](../db/queries.ts) | 执行向量检索和全文检索，检查文档归属与可见性 |
| [检索评测](../../evals/README.md) | 比较文档命中、证据覆盖、上下文精确率和无答案题误检率 |

每个结果包含 `chunkId`、`resourceId`、文件名、片段编号和页码。页码从 1 开始，演示文稿和电子表格对应幻灯片和工作表序号，纯文本的页码为空。各阶段按实际执行情况记录向量距离 `vectorDistance`、全文得分 `lexicalRank`、融合得分 `fusionScore`、重排得分 `rerankScore`、排序方式 `reranker` 和远程调用结果 `rerankerAttempt`。

## 使用方法

调用前先通过 `getRetrievalScopeForChat` 校验用户身份和对话归属，取得 `scope`。下面的示例展示项目内对话的检索范围。

```typescript
import { retrieveDocumentChunks } from "@/lib/rag/retrieve";

const chunks = await retrieveDocumentChunks({
  scope: {
    principalId: "user-uuid",
    collectionIds: ["chat-collection-uuid", "project-collection-uuid"],
  },
  query: "PostgreSQL JSONB 索引",
  limit: 5,
  strategy: "hybrid",
  useRerank: true,
});
```

独立对话只能检索自己的资料集合。项目内的对话还能检索项目共享的资料集合。数据库会检查 `principalId`，仅知道集合编号无法读取其他用户的资料。新路由和模型工具都要传入核验过的 `scope`。单独传 `chatId` 的方式仅供内部评测兼容旧调用。

两路查询都检查文档归属、就绪状态和集合关联是否启用。同一文档同时关联项目和当前对话时，用 `EXISTS` 判断可见性，避免同一片段占用两个候选位置。省略 `documentIds` 时检索所有可见文档，传入空数组时直接返回空结果。没有向量的片段仍可参与全文检索。

## 并发检索与故障处理

- `hybrid` 同时启动全文检索和查询向量化。向量生成后立即查询 pgvector，两路都结束后再做 RRF。
- `vector` 只走向量分支。没有配置 `ZHIPU_API_KEY` 时，向量化在发送请求前失败。
- `lexical` 只走全文检索，不调用向量化服务。
- 混合检索中任一路失败时，继续使用另一路的候选。两路都失败，或指定的唯一分支失败时，
  抛出 `RetrievalUnavailableError`。正常查无匹配返回空数组。

传入空对象 `diagnostics` 可读取各阶段耗时和候选数。成功但没有结果的分支计数为 0。
失败分支没有计数，`vectorError` 或 `lexicalError` 记录阶段和错误类型，例如
`embedding_timeout`、`embedding_unconfigured`、`vector_failed`。远程重排失败后使用
本地排序时会记录 `rerankError`。这些字段不包含查询文本、SQL 参数或远程响应正文。

调用方可以传入 `signal` 取消检索。查询向量化的请求和重试共用 8 秒，远程重排最多等待 6 秒。
每条检索 SQL 在 8 秒后或外部取消时通过 postgres.js 发送取消请求，并等待驱动返回，
实际结束时间受服务器响应影响。外部取消会传回调用方，不会触发另一种检索或排序策略。
批量入库的向量化仍沿用原有的单次请求超时。

## 排序与回退

每个片段在一路检索中的排名为 `rank` 时，这一路贡献 `1 / (k + rank)` 分，默认 `k = 60`。将两路贡献相加就是 RRF 得分。只在一路出现的片段保留该路分数，两路都没命中时返回空数组。

启用重排后，阿里云百炼的 `qwen3-rerank` 需要同时配置 `ALIYUN_RERANK_API_KEY` 和 `ALIYUN_RERANK_BASE_URL`。后者填写包含 `/api/v1` 的工作空间地址。缺少配置或远程调用失败时，程序按查询词覆盖率、短语匹配和文本长度在本地排序。若候选数已在返回数量限制内，且无需远程打分，就保留原有顺序。

## 相关度阈值（拒答）

按数量截取前几名时，无答案的问题也可能匹配到无关片段。设置 `RAG_MIN_RERANK_SCORE` 后，程序会丢弃远程重排得分低于阈值的片段。如果没有片段留下，`retrieveDocuments` 会提示模型资料中没有相关内容。

- 阈值为 0 到 1 之间的数，只作用于远程重排。本地排序和保留原顺序返回的结果都不按这个值过滤。
- 启用阈值且已配置远程重排时，即使候选数不超过返回上限，也需要请求远程服务打分。
- 默认不设阈值。可以先在不设阈值的情况下运行远程重排评测，再看[阈值回放](../../evals/README.md#离线回放重排阈值)，比较每个分数下漏掉的证据和无答案题的误检情况。

## 数据库索引

全文索引 `chunk_search_text_idx` 使用 `GIN (to_tsvector('simple', coalesce("searchText", "content")))`。`lexicalSearch` 需要使用相同的表达式才能利用索引。向量检索使用 pgvector 的余弦距离。

在迁移 `0015_chunk_search_text` 之前入库的片段没有 `searchText`。直接搜索原文时，中文无法按词匹配。请先核对目标数据库，再执行迁移和分词回填。

```bash
pnpm db:migrate
pnpm rag:backfill-search-text
```

切换到 WebAssembly 分词后，文档处理版本为 `chat-rag-v3`，小文本处理版本为 `terra-text-v2`。旧索引仍然可读，但内容去重和评测对话都不会跨版本复用。回填只处理缺少分词结果的行。若要比较两种分词实现，请在独立测试库重新导入同一批文档。

## 验证

下面的单元测试、离线评测和两组预检无需访问外部模型。

```bash
pnpm test:unit
pnpm eval:rag:smoke
pnpm eval:rag:real -- --dry-run
pnpm eval:rag:full -- --dry-run
```

如需在真实数据库上比较项目场景的四种策略，先按[评测说明](../../evals/README.md)配置服务。此命令会调用外部接口，可能产生费用。

```bash
pnpm eval:rag:real -- --dataset=project --strategies=all
```

各阶段的验证记录和待办事项见 [RAG 可靠性与通用化改进计划](../../docs/plans/2026-07-19-rag-improvement-and-generalization-plan.md)。
