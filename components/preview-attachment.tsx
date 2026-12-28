import {
  FileEditIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  PresentationIcon,
} from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import type { Attachment } from "@/lib/types";
import { Loader } from "./elements/loader";
import { CrossSmallIcon } from "./icons";
import { ImageLightbox } from "./image-lightbox";
import { Button } from "./ui/button";

const fileTypeIconMap: Record<string, React.ReactNode> = {
  "application/pdf": <FileTextIcon className="size-5" />,
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": (
    <FileEditIcon className="size-5" />
  ),
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": (
    <FileSpreadsheetIcon className="size-5" />
  ),
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": (
    <PresentationIcon className="size-5" />
  ),
  "text/plain": <FileTextIcon className="size-5" />,
};

export const PreviewAttachment = ({
  attachment,
  isUploading = false,
  onRemove,
}: {
  attachment: Attachment;
  isUploading?: boolean;
  onRemove?: () => void;
}) => {
  const { name, url, contentType } = attachment;
  const [lightboxOpen, setLightboxOpen] = useState(false);

  if (!contentType?.startsWith("image")) {
    return (
      <div
        className="flex h-14 max-w-[min(74vw,260px)] shrink-0 items-center gap-2 rounded-xl border bg-muted/50 pr-1 pl-3 text-sm"
        data-testid="input-attachment-preview"
      >
        {isUploading ? (
          <span data-testid="input-attachment-loader">
            <Loader size={16} />
          </span>
        ) : (
          (fileTypeIconMap[contentType] ?? <FileTextIcon className="size-5" />)
        )}
        <span className="truncate" title={name}>
          {name}
        </span>
        {onRemove && !isUploading ? (
          <Button
            aria-label={`取消附加 ${name}`}
            className="size-10 shrink-0"
            onClick={onRemove}
            type="button"
            variant="ghost"
          >
            <CrossSmallIcon size={14} />
          </Button>
        ) : (
          <span className="pr-1 text-muted-foreground text-xs">
            {contentTypeToLabel(contentType, name)}
          </span>
        )}
      </div>
    );
  }

  return (
    <>
      <div
        className="group relative size-16 overflow-hidden rounded-lg border bg-muted"
        data-testid="input-attachment-preview"
      >
        <Image
          alt={name ?? "An image attachment"}
          className="size-full cursor-pointer object-cover"
          height={64}
          onClick={() => setLightboxOpen(true)}
          src={url}
          width={64}
        />

        {isUploading && (
          <div
            className="absolute inset-0 flex items-center justify-center bg-black/50"
            data-testid="input-attachment-loader"
          >
            <Loader size={16} />
          </div>
        )}

        {onRemove && !isUploading && (
          <Button
            aria-label="移除图片"
            className="absolute top-0.5 right-0.5 size-4 rounded-full p-0 opacity-0 transition-opacity group-hover:opacity-100"
            onClick={onRemove}
            size="sm"
            type="button"
            variant="destructive"
          >
            <CrossSmallIcon size={8} />
          </Button>
        )}

        <div className="absolute inset-x-0 bottom-0 truncate bg-linear-to-t from-black/80 to-transparent px-1 py-0.5 text-[10px] text-white">
          {name}
        </div>
      </div>

      {lightboxOpen && url && (
        <ImageLightbox
          alt={name ?? "Image"}
          onClose={() => setLightboxOpen(false)}
          src={url}
        />
      )}
    </>
  );
};

function contentTypeToLabel(contentType: string, name: string): string {
  // The text store serves Markdown as inert plain text. Keep the original
  // format visible on the attachment without changing its download MIME type.
  if (contentType === "text/plain" && /\.(md|markdown)$/i.test(name)) {
    return "MD";
  }
  const mapping: Record<string, string> = {
    "application/pdf": "PDF",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      "DOCX",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "XLSX",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      "PPTX",
    "text/plain": "TXT",
    "text/markdown": "MD",
  };
  return mapping[contentType] ?? "FILE";
}
