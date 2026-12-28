"use client";

import type { ComponentProps } from "react";
import { defaultRehypePlugins, Streamdown } from "streamdown";
import { type CitationProps, SourceLink } from "@/components/message-sources";
import { markCitations } from "@/lib/rag/citation-markers";
import { cn } from "@/lib/utils";

type ResponseProps = ComponentProps<typeof Streamdown> & {
  citations?: CitationProps;
};

export function Response({
  className,
  children,
  citations,
  ...props
}: ResponseProps) {
  const numbers = new Set(citations?.sources.map((source) => source.number));
  const links: ComponentProps<typeof Streamdown> =
    citations && numbers.size
      ? {
          rehypePlugins: [
            ...Object.values(defaultRehypePlugins),
            () => (tree) => {
              markCitations(tree, numbers);
            },
          ],
          components: {
            sup: ({ node, children: label }) => {
              const id = Number(node?.properties?.["data-terra-source"]);
              const source = citations.sources.find(
                (item) => item.number === id
              );
              return source ? (
                <SourceLink onOpen={citations.onOpen} source={source} />
              ) : (
                <sup>{label}</sup>
              );
            },
          },
        }
      : {};
  return (
    <Streamdown
      className={cn(
        "size-full [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_code]:whitespace-pre-wrap [&_code]:break-words [&_pre]:max-w-full [&_pre]:overflow-x-auto",
        className
      )}
      {...links}
      {...props}
    >
      {children}
    </Streamdown>
  );
}
