import type { ChatMessage } from "@/lib/types";

// A continuation may supply the user's decision, never a replacement history,
// model-generated tool arguments or new citation targets.
export function applyToolApprovals(
  saved: ChatMessage[],
  submitted: ChatMessage[]
) {
  const original = saved.at(-1);
  const incoming = submitted.at(-1);
  if (
    original?.role !== "assistant" ||
    incoming?.role !== "assistant" ||
    original.id !== incoming.id ||
    !Array.isArray(incoming.parts)
  ) {
    return null;
  }
  let changed = false;
  const parts = original.parts.map((part) => {
    if (!("state" in part) || part.state !== "approval-requested") {
      return part;
    }
    for (const reply of incoming.parts) {
      if (
        reply &&
        reply.type === part.type &&
        "state" in reply &&
        reply.state === "approval-responded" &&
        reply.toolCallId === part.toolCallId &&
        reply.approval?.id === part.approval.id &&
        typeof reply.approval.approved === "boolean"
      ) {
        changed = true;
        return {
          ...part,
          state: "approval-responded" as const,
          approval: { id: part.approval.id, approved: reply.approval.approved },
        };
      }
    }
    return part;
  });
  return changed
    ? [...saved.slice(0, -1), { ...original, parts } as ChatMessage]
    : null;
}
