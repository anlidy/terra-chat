// Walk rendered Markdown nodes, after the normal sanitizers. A marker
// inside a code example or a link must stay literal.
type Node = {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, string>;
  children?: Node[];
};

const literal = new Set([
  "a",
  "pre",
  "code",
  "script",
  "style",
  "math",
  "svg",
  "textarea",
  "button",
]);

export function markCitations(node: Node, numbers: ReadonlySet<number>) {
  if (!node.children || literal.has(node.tagName ?? "")) {
    return;
  }
  node.children = node.children.flatMap((child) => {
    if (child.type !== "text" || !child.value) {
      markCitations(child, numbers);
      return [child];
    }
    const result: Node[] = [];
    let start = 0;
    for (const match of child.value.matchAll(/\[S([1-9]\d*)\]/gu)) {
      if (!numbers.has(Number(match[1]))) {
        continue;
      }
      if (match.index > start) {
        result.push({
          type: "text",
          value: child.value.slice(start, match.index),
        });
      }
      result.push({
        type: "element",
        tagName: "sup",
        properties: { "data-terra-source": match[1] },
        children: [{ type: "text", value: match[0] }],
      });
      start = match.index + match[0].length;
    }
    if (start < child.value.length) {
      result.push({ type: "text", value: child.value.slice(start) });
    }
    return result;
  });
}
