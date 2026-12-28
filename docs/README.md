# 项目文档

> **状态** 维护中
>
> **范围** 仓库文档目录和维护规则
>
> **最后核验** 2026-12-28

本页列出 Terra Chat 的文档与维护状态。运行行为以代码和配置为准，文档说明设计取舍、验证方法和使用限制。

## 文档分层

| 类型 | 位置 | 用途 |
| --- | --- | --- |
| 产品入口 | [`README.md`](../README.md) | 访客演示、只读示例、模型设置、本地启动与浏览器测试 |
| 仓库工作约定 | [`AGENTS.md`](../AGENTS.md) | 开发规则、验证要求、文档维护 |
| 长期架构文档 | `docs/*.md` | 跨模块且随当前实现维护的说明 |
| 模块文档 | `<module>/README.md` | 与单一模块共同演进的实现说明 |
| 变更规格 | `openspec/changes/<change-id>/` | 提案、设计、规格与任务清单 |
| 设计与执行记录 | `docs/specs/`、`docs/plans/` | 带日期的阶段性设计和计划，不代表已上线行为 |

## 当前架构文档

| 文档 | 状态 | 说明 |
| --- | --- | --- |
| [产品上下文](../PRODUCT.md) | 维护中 | 用户、产品目标、定位、设计原则与无障碍基线 |
| [界面设计系统](../DESIGN.md) | 维护中 | 产品界面的颜色、排版、布局、组件和响应式规则 |
| [流式文档架构](artifacts.md) | 维护中 | 同步 Markdown 解析、流事件批处理、预览/编辑边界、保存与错误恢复、性能基准和扩展方式 |
| [RAG 检索架构](../lib/rag/README.md) | 维护中 | 独立直查接口、引用权限、中文分词、并行检索、排名融合与降级 |
| [RAG 评测](../evals/README.md) | 维护中 | 数据库集成测试、阈值回放、检索指标和失败报告处理 |

## 变更记录

OpenSpec 目录记录功能变更的原因和实施进度。确认功能是否可用时，请同时核对实现和测试。

| 变更 | 状态 | 备注 |
| --- | --- | --- |
| [`add-multimodal`](../openspec/changes/add-multimodal/proposal.md) | 进行中 | 仍有未完成任务 |
| [`add-settings-panel`](../openspec/changes/add-settings-panel/proposal.md) | 已实现 | 任务清单已完成，归档前仍需核对实现与文档 |
| [`feat-rag`](../openspec/changes/feat-rag/proposal.md) | 已实现 | 规格结构已修复且校验通过，归档前仍需复核模块文档与代码 |
| [`refactor-prompts`](../openspec/changes/refactor-prompts/proposal.md) | 进行中 | 仍有未完成任务 |
| [`refactor-styles`](../openspec/changes/refactor-styles/proposal.md) | 进行中 | 尚需验证主要界面能否正常使用 |
| [`refactor-thinking`](../openspec/changes/refactor-thinking/proposal.md) | 已实现 | 任务清单已完成，归档前仍需核对实现 |
| [`add-project-knowledge-base`](../openspec/changes/add-project-knowledge-base/proposal.md) | 进行中 | [项目与子会话测试](../tests/e2e/projects.test.ts)已在[持续集成环境](https://github.com/anlidy/terra-chat/actions/runs/52284269994)通过。任务清单仍有视觉回归待确认 |

## 设计与计划记录

| 文档 | 状态 | 说明 |
| --- | --- | --- |
| [RAG 可靠性与通用化改进计划](plans/2026-07-19-rag-improvement-and-generalization-plan.md) | 进行中 | 阶段 0 已完成 20 题历史回放与独立 PostgreSQL 集成测试，75 题四策略基线仍待运行 |
| [RAG 评测方案设计](specs/2026-07-19-rag-evaluation-first-design.md) | 已实现 | 评测优先的 RAG 改进设计 |
| [RAG 评测实施计划](plans/2026-07-19-rag-evaluation-first.md) | 已实现 | 对应设计的分步实施计划 |

## 生命周期

下表列出本目录使用的中文状态及其在设计记录中的原始标记，便于查找历史文档。

| 状态 | 原始标记 | 含义 |
| --- | --- | --- |
| 已提议 | `Proposed` | 已形成方案，尚未实施 |
| 进行中 | `In progress` | 正在实施，文档可能只覆盖部分功能 |
| 维护中 | `Active` | 描述当前行为，随代码更新 |
| 已实现 | `Implemented` | 实现和必要验证已完成，归档前仍需复核文档 |
| 待复核 | `Needs review` | 可能存在偏差，使用前先核对代码 |
| 已替代 | `Superseded` | 已有新文档，旧文档保留跳转链接 |

## 维护检查清单

1. 按文档用途选择存放位置，区分产品入口、长期说明、模块说明、变更规格和阶段性计划。
2. 在标题后写明状态、范围和最后核验日期。计划类文档至少写明状态。
3. 避免复制环境变量、命令或架构说明，优先链接到唯一维护位置。
4. 使用稳定的文件和符号名称，避免依赖行号。
5. 检查相对链接、命令和代码示例。
6. 功能落地时同步更新对应文档和本目录状态。旧文档应标明替代它的新文档。
