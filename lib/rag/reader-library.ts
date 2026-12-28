import type { RetrievedChunk } from "./types";

// Each document keeps a stable UUID prefix. Suffix 0000 identifies the file.
function documentChunks(
  prefix: string,
  fileName: string,
  paragraphs: string[]
) {
  return paragraphs.map((content, chunkIndex) =>
    Object.freeze({
      chunkId: prefix + String(chunkIndex + 1).padStart(4, "0"),
      resourceId: `${prefix}0000`,
      chunkIndex,
      fileName,
      content,
      pageNumber: null,
    })
  );
}

export const readerLibrary: RetrievedChunk[] = [
  ...documentChunks("f0dd989a-4824-4ac6-9fb6-cc231ebd", "文档问答.md", [
    "Terra Chat 根据当前会话确定检索范围。在对话里上传的报价单是这次对话的私有附件。要让同一项目里的其他会话也能查到这份报价单，可以把它加入项目知识库。",
    "资料直查无需模型密钥，支持上传 UTF-8 编码的 TXT 和 Markdown 文件。想核对引用的出处，可按文件名和片段序号查找原文。模型问答中已按页解析的 PDF 还会保留页码，方便查看资料来自哪一页。",
    "Terra Chat 的文档问答接入模型后，会先从资料里查找依据，再交给模型生成回答（RAG）。向量检索按语义查找相近的表达，PostgreSQL 全文检索按关键词匹配型号和错误码。混合检索让两路并行查询，再用 RRF 合并排名，同一段原文命中两次也只列一次。",
    "混合检索时，如果向量检索超时，Terra Chat 会继续使用全文检索的结果，并记录超时原因。全文检索失败时则回退到向量检索。两路都失败时，系统会报告检索服务不可用。",
  ]),
  ...documentChunks("c911fd42-87e0-456d-b5d5-2b22c310", "文件审阅.md", [
    "开启文件审阅后，mini-agent 在写入文件或应用补丁前展示差异（diff）。先核对目标路径，再查看增删行和前后文。每次批准只对眼前这份修改生效，下一次写入需要重新确认。",
    "审阅期间，你仍然可以手动修改文件。批准后，mini-agent 会在写入前复查文件版本和内容。如果文件被修改或替换，工具会报告冲突，避免覆盖你刚保存的本地改动。重新读取文件后，再提交修改。",
    "文件审阅超时、拒绝修改或 WebSocket 断开连接都会取消这次待审的写入。断线后再连接，之前已经批准并写入的修改仍会保留，过期的确认无法继续使用。",
    "文件审阅只接受工作区内的普通 UTF-8 文本文件。修改前后的单个文件最大为 128 KiB，最多 2048 行。超过大小或行数限制时，工具会拒绝写入，避免让你根据不完整的预览做决定。",
  ]),
  ...documentChunks("6f989a94-a03f-4b61-9093-61df41e7", "流式渲染.md", [
    "流式输出时，每收到一小段文字就重新解析整篇 Markdown，文档越长，编辑器越容易卡顿。为减少流式渲染的开销，Terra Chat 先把文本增量放进队列，再用 requestAnimationFrame 在浏览器下一帧批量更新编辑器。",
    "合并流式数据时，文本增量按顺序追加。例如，先收到“周”，再收到“报”，拼起来就是“周报”。代码、表格和图片传来的是完整快照，同一批里每种类型只保留最后一份。",
    "前端渲染基准用 800 个文本增量对比两种处理方式。逐段更新需要解析 Markdown 800 次，每 16 段合并一批只需解析 50 次。实际使用时按帧分批，每批数量取决于数据到达的速度。",
    "文档、代码和表格编辑器都采用动态导入，减少首屏加载的 JavaScript 体积。打开空白对话时可以先显示聊天界面，等到需要编辑代码时再按需加载 CodeMirror。",
  ]),
];

Object.freeze(readerLibrary);
