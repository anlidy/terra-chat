# RAG 检索架构

> **状态**：Active
>
> **范围**：检索、融合、重排序和原文引用
>
> **最后核验**：2026-12-28

## 资料直查和模型问答

- `terra/reader` 通过 `POST /api/reader` 直接返回原文。接口只接受当前用户的单条查询，拒绝工具审批、模型生成和跨站请求。没有关联资料时，只在内置示例中匹配。有关联资料时，只在当前用户、对话及所属项目中检索已启用、已就绪的内容。先取最多 16 个全文候选，再依据查询词与相邻词组的重合程度排序。无命中时给出提示，不发起外部模型请求。
- UTF-8 TXT 和 Markdown 的轻量路径将原文分片、分词结果、关联关系和状态在同一事务中写入 PostgreSQL。下载按分片编号拼回原文。相同用户、内容哈希和流水线版本可复用已就绪资源，纯文本与向量索引的版本不同。
- 接入模型后，主动检索和工具检索按配置选择策略。配置 `ZHIPU_API_KEY` 可走混合检索，未配置时使用全文检索。模型服务收到检索到的上下文。
- 每轮回答共用引用表。主动检索和工具返回的相同片段共用编号，界面只链接本轮登记过的 `[S1]` 等标记，跳过代码片段。消息保存定位信息。点击引用时，`/api/chats/[id]/sources/[chunkId]` 重新校验资源范围。移除最后一个有效关联后旧引用不再提供原文，历史消息中已写出的文字仍然可见。
- 私有资料的访问权限与分享的对话正文分开检查。公开阅读不附带私有文件和引用元数据。

## 检索流水线

应用中的主动检索和 `retrieveDocuments` 工具共用同一个入口：

```text
(查询向量化 → pgvector 稠密向量检索) 与 PostgreSQL 全文检索并行
→ Reciprocal Rank Fusion（RRF）
→ 可选阿里云百炼 qwen3-rerank（未配置或调用失败时使用确定性启发式回退）
→ 可选相关度阈值（RAG_MIN_RERANK_SCORE，仅作用于远端 rerank 分数）
```

PostgreSQL 分支使用 `to_tsvector('simple', ...)`、`to_tsquery` 和
`ts_rank_cd`，这是 PostgreSQL 原生 lexical/full-text ranking，**不是 BM25**。

`simple` 解析器不会切分中文，所以分词在应用里完成（`lib/rag/search-text.ts`），
入库和查询使用同一套 jieba-wasm 分词：

- 入库：每个 chunk 用 `cutForSearch` 切词后存入 `DocumentChunk.searchText`
  （长词同时保留其中的短词，如“工作日 → 工作、工作日”），GIN 索引建在
  `to_tsvector('simple', coalesce("searchText", "content"))` 上；
- 查询：用 `cut` 切词、转小写、去掉少量停用词后用 **OR**（`|`）连接。自然语言问题
  几乎不可能所有词都出现在同一个 chunk 里，AND 会让这一路几乎总是返回空；
  `ts_rank_cd` 仍会把命中词更多的 chunk 排在前面。

## 代码边界

- `lib/rag/retrieve.ts` 校验检索范围和查询文本，为评测保留 `chatId` 兼容入口。
- `lib/rag/hybrid-search.ts` 负责并发调度、按需向量化、故障处理和结果排序。
- `lib/rag/fusion.ts`：纯 RRF；按数据库 `chunkId` 去重。
- `lib/rag/rerank.ts`：保留检索元数据并增加 `rerankScore`。
- `lib/rag/config.ts`：集中声明当前 pipeline、embedding model 和维度版本信息。
- `lib/rag/search-text.ts`：入库与查询共用的 jieba 分词和停用词。
- `lib/rag/lexical-query.ts`：构造可安全传给 PostgreSQL 的中英文 OR tsquery。
- `lib/rag/relevance.ts`：按 rerank 分数过滤低相关结果。
- `lib/rag/parse.ts`：TXT 本地解码；其他受支持文档交给 LlamaCloud **按页**解析
  （`expand: ["markdown"]`），每个 chunk 带上所在页码（从 1 开始；Office 文件为
  幻灯片/工作表序号），页眉页脚不进入正文。
- `lib/db/queries.ts`：只负责独立的向量查询和 lexical 查询。
- `evals/`：离线 smoke、分层中英文真实检索基准与可选答案评测；报告分离文档命中、具体证据命中、上下文精确率和拒答误检，详见 [`evals/README.md`](../../evals/README.md)。

标准结果包含 `chunkId`、`resourceId`、文件名、块号、页码，以及可用的
`vectorDistance`、`lexicalRank`、`fusionScore`、`rerankScore`、实际 `reranker`，
以及远端排序的成功/失败尝试信息。

## 使用方法

调用方应使用统一服务，不直接组合 embedding 与数据库查询：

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

应用层通过 `getRetrievalScopeForChat` 将会话映射到 collection。独立会话只包含自己的
chat collection；项目会话同时包含 chat collection 和 project collection。检索查询还会
校验 `principalId`，不能仅凭 collection ID 跨用户读取资料。`chatId` 输入只保留给内部
评测兼容路径，新路由和 AI tools 必须显式传入 owner-checked scope。

两条 SQL 都检查文档归属、就绪状态和启用的集合关联。同一份文档同时挂在项目和当前会话时，
用 `EXISTS` 判断可见性，这样每个片段只占一个候选位。省略 `documentIds` 会检索可见范围内的
文档，显式传入空列表则不检索。没有向量的片段仍可参与全文检索。

## 并发检索与故障处理

- `hybrid` 同时启动全文检索和查询向量化。向量生成后立即查询 pgvector，两路都结束后再做 RRF。
- `vector` 只走向量分支。没有配置 `ZHIPU_API_KEY` 时，向量化在发送请求前失败。
- `lexical` 只走全文检索，不调用向量化服务。
- 混合检索中任一路失败时，继续使用另一路的候选。两路都失败，或指定的唯一分支失败时，
  抛出 `RetrievalUnavailableError`。正常查无匹配返回空数组。

传入空对象 `diagnostics` 可读取各阶段耗时和候选数。成功但没有结果的分支计数为 0。
失败分支没有计数，`vectorError` 或 `lexicalError` 记录阶段和错误类型，例如
`embedding_timeout`、`embedding_unconfigured`、`vector_failed`。远端重排失败后使用
本地排序时会记录 `rerankError`。这些字段不包含查询文本、SQL 参数或远端响应正文。

调用方可以传入 `signal` 取消检索。查询向量化的请求和重试共用 8 秒，远端重排最多等待 6 秒。
每条检索 SQL 在 8 秒后或外部取消时通过 postgres.js 发送取消请求，并等待驱动返回，
实际结束时间受服务器响应影响。外部取消会传回调用方，不会触发另一种检索或排序策略。
批量入库的向量化仍沿用原有的单次请求超时。

## 排序与回退

RRF 使用 `Σ 1 / (k + rank)`，默认 `k = 60`。一路没有结果时，另一路仍会
按 RRF 的单列表分数返回；两路都为空时返回空数组。开启 rerank 时，候选结果
由阿里云百炼 `qwen3-rerank` 排序。需同时配置 `ALIYUN_RERANK_API_KEY` 与
`ALIYUN_RERANK_BASE_URL`；后者是包含 `/api/v1` 的工作空间基址。未配置或远端调用
失败时使用本地启发式排序（与全文检索相同的分词，统计查询词覆盖率），评测结果会保留
远端失败原因和实际回退方式。

## 相关度阈值（拒答）

仅按 Top-N 截取候选时，即使没有答案也可能返回低相关度片段。设置
`RAG_MIN_RERANK_SCORE`（0–1）后，远端 rerank 分数低于阈值的 chunk 会被丢弃，
全部被丢弃时 `retrieveDocuments` 会明确告诉模型“文档里没有相关内容”。

- 阈值只用于远端 qwen3-rerank 的 0–1 分数；启发式回退和 identity 直通的分数
  不按阈值过滤；
- 开启阈值后，即使候选数不超过 topK 也会调用远端 rerank 打分；
- 默认不开启。先跑一次不带阈值的远端 rerank 评测，按报告里的
  “Rerank Threshold Sweep” 选值（误检率降下来、证据命中几乎不掉的那一档）再设置。

## 数据库索引

全文索引是 `chunk_search_text_idx`：
`GIN (to_tsvector('simple', coalesce("searchText", "content")))`，
`lexicalSearch` 必须使用同一表达式才能命中索引。向量检索使用 pgvector 余弦距离。

迁移 `0015_chunk_search_text` 之前入库的 chunk 没有 `searchText`，会回退到原文，
中文无法被分词匹配。迁移后运行一次回填：

```bash
pnpm db:migrate
pnpm rag:backfill-search-text
```

分词实现切换到 WebAssembly 后，`RAG_PIPELINE_VERSION` 为 `chat-rag-v3`，
小文本为 `terra-text-v2`。内容去重与评测会话不跨处理版本复用。
旧索引仍可读。上面的回填只处理缺少分词结果的行。若要比较不同分词实现，请在独立测试库重新摄取相同文档。

## 验证

```bash
pnpm test:unit
pnpm eval:rag:smoke
pnpm eval:rag:real -- --dry-run
pnpm eval:rag:real -- --dataset=project --strategies=all
pnpm eval:rag:full -- --dry-run
```

一键真实评测、手工单策略运行和指标口径见
[`evals/README.md`](../../evals/README.md)。
当前阶段、已完成基线和后续质量工作记录在
[`RAG 可靠性与通用化改进计划`](../../docs/plans/2026-07-19-rag-improvement-and-generalization-plan.md)。
