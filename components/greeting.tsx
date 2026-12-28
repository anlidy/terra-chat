import { TerraMark } from "./terra-mark";

export function Greeting({
  reader,
  hasDocuments,
}: {
  reader: boolean;
  hasDocuments: boolean;
}) {
  return (
    <div className="mb-6 flex flex-col items-center text-center sm:mb-8">
      <TerraMark className="mb-4 size-12 text-teal-800 dark:text-teal-300" />
      <h1 className="font-semibold text-2xl tracking-tight sm:text-[28px]">
        {reader ? "想从资料里查什么？" : "今天想聊点什么？"}
      </h1>
      <p className="mt-2 max-w-md text-balance text-muted-foreground text-sm leading-6">
        {reader
          ? hasDocuments
            ? "按关键词检索当前资料，点击引用即可核对原文。"
            : "试试下方的示例，或上传自己的资料。点击引用可核对原文。"
          : "直接提问，或上传资料，让模型结合原文回答。"}
      </p>
    </div>
  );
}
