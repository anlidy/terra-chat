# RAG 检索架构

> **状态**：Active
>
> **范围**：`lib/rag/` 的检索、融合与重排序
>
> **最后核验**：2026-10-07

## 检索流水线

应用中的主动检索和 `retrieveDocuments` 工具共用同一个入口：

```text
pgvector 稠密向量检索 + PostgreSQL lexical 全文检索
→ Reciprocal Rank Fusion（RRF）
→ 可选阿里云百炼 qwen3-rerank（未配置或调用失败时使用确定性启发式回退）
→ 可选相关度阈值（RAG_MIN_RERANK_SCORE，仅作用于远端 rerank 分数）
```

PostgreSQL 分支使用 `to_tsvector('simple', ...)`、`to_tsquery` 和
`ts_rank_cd`，这是 PostgreSQL 原生 lexical/full-text ranking，**不是 BM25**。

`simple` 解析器不会切分中文，所以分词在应用里完成（`lib/rag/search-text.ts`），
入库和查询使用同一套 jieba 分词：

- 入库：每个 chunk 用 `cutForSearch` 切词后存入 `DocumentChunk.searchText`
  （长词同时保留其中的短词，如“工作日 → 工作、工作日”），GIN 索引建在
  `to_tsvector('simple', coalesce("searchText", "content"))` 上；
- 查询：用 `cut` 切词、转小写、去掉少量停用词后用 **OR**（`|`）连接。自然语言问题
  几乎不可能所有词都出现在同一个 chunk 里，AND 会让这一路几乎总是返回空；
  `ts_rank_cd` 仍会把命中词更多的 chunk 排在前面。

lexical 查询失败时 hybrid 只用向量一路继续，并在诊断信息里记录 `lexicalError`，
评测报告会把它标为无效的 hybrid 基线。

## 代码边界

- `lib/rag/retrieve.ts`：应用级统一入口，负责查询校验和生成一次 embedding。
- `lib/rag/hybrid-search.ts`：按 `vector`、`lexical` 或 `hybrid` 策略调度检索。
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

策略语义：

- `vector`：仅 pgvector；会生成 query embedding。
- `lexical`：仅 PostgreSQL 全文检索；不会生成 embedding。
- `hybrid`：两路并行召回后使用 RRF。

## 排序与回退

RRF 使用 `Σ 1 / (k + rank)`，默认 `k = 60`。一路没有结果时，另一路仍会
按 RRF 的单列表分数返回；两路都为空时返回空数组。开启 rerank 时，候选结果
由阿里云百炼 `qwen3-rerank` 排序。需同时配置 `ALIYUN_RERANK_API_KEY` 与
`ALIYUN_RERANK_BASE_URL`；后者是包含 `/api/v1` 的工作空间基址。未配置或远端调用
失败时使用本地启发式排序（与全文检索相同的分词，统计查询词覆盖率），评测结果会保留
远端失败原因和实际回退方式。

## 相关度阈值（拒答）

只取 Top-N 时，知识库里没有答案的问题也一定会拿到 5 个“最相近”的 chunk。设置
`RAG_MIN_RERANK_SCORE`（0–1）后，远端 rerank 分数低于阈值的 chunk 会被丢弃，
全部被丢弃时 `retrieveDocuments` 会明确告诉模型“文档里没有相关内容”。

- 只有远端 qwen3-rerank 的分数是 0–1 的校准分数；启发式回退和 identity 直通的分数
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

`RAG_PIPELINE_VERSION` 已升到 `chat-rag-v2`（按页解析 + 分词索引），旧版本的
资源不会被内容去重复用，评测也不会复用旧的评测会话。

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
