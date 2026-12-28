import type { RetrievedChunk } from "./types";

export { readerLibrary } from "./reader-library";

const MAX_QUERY_LENGTH = 2000;

// Normalize concepts on both sides. No query is mapped to a particular source.
const synonyms: [RegExp, string][] = [
  [/\bterra[ -]chat\b/gu, "terrachat"],
  [/\bmini[ -]agent\b/gu, "miniagent"],
  [/\b(?:embeddings?|vectors?)\b|向量化|嵌入模型/gu, "向量"],
  [/\b(?:full[ -]text|lexical|keywords?)\b|关键词|关键字/gu, "全文"],
  [/\b(?:retrieval|search|query)\b|搜索|搜寻|查询/gu, "检索"],
  [/\b(?:timeouts?|timed? out)\b/gu, "超时"],
  [/\b(?:fails?|failed|failure|unavailable)\b|不可用|报错|出错|挂了/gu, "失败"],
  [/\b(?:chat|conversation)\b|聊天/gu, "对话"],
  [/\battachments?\b/gu, "附件"],
  [/第几页|哪一页/gu, "页码"],
  [/\b(?:reviews?|approval)\b|审批|审查|审核|评审/gu, "审阅"],
  [/\boverwrite\b/gu, "覆盖"],
  [/\bconflicts?\b/gu, "冲突"],
  [/\bduring\b/gu, "期间"],
  [/\bfiles?\b/gu, "文件"],
  [
    /\b(?:edits?|changes?|changed|modified)\b|改动|改了|改过|变更|改写/gu,
    "修改",
  ],
  [/\bdisconnect(?:s|ed)?\b|断开连接|掉线|断连/gu, "断线"],
  [/\bstream(?:s|ing)?\b/gu, "流式"],
  [/\brender(?:s|ing)?\b/gu, "渲染"],
  [/\b(?:jank|lag|stutter(?:s|ing)?)\b|掉帧|卡住|不流畅|响应慢/gu, "卡顿"],
  [/\braf\b/gu, "requestanimationframe"],
];

function normalize(text: string) {
  return synonyms.reduce(
    (value, [pattern, term]) => value.replace(pattern, term),
    text.normalize("NFKC").toLowerCase()
  );
}

// Overlapping Han pairs keep terms searchable without a native segmenter.
// Latin words and numbers stay whole, so "50" never matches "150".
function features(text: string) {
  const runs =
    text.match(/\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{N}])+/gu) ?? [];
  const words: string[] = [];
  for (const run of runs) {
    if (/\p{Script=Han}/u.test(run)) {
      const chars = Array.from(run);
      for (let i = 1; i < chars.length; i++) {
        words.push(chars[i - 1] + chars[i]);
      }
    } else {
      words.push(run);
    }
  }
  const pairs = new Set<string>();
  for (let i = 1; i < words.length; i++) {
    if (words[i - 1] !== words[i]) {
      pairs.add(`${words[i - 1]} ${words[i]}`);
    }
  }
  return { words: new Set(words), pairs };
}

function overlap(query: Set<string>, body: Set<string>) {
  let count = 0;
  for (const word of query) {
    if (body.has(word)) {
      count++;
    }
  }
  return count;
}

/** Local excerpt search only. The supplied passages are the entire search scope. */
export function rankPassages(
  query: string,
  passages: RetrievedChunk[],
  limit = 3
): RetrievedChunk[] {
  if (
    typeof query !== "string" ||
    query.length > MAX_QUERY_LENGTH ||
    !Array.isArray(passages) ||
    !Number.isFinite(limit) ||
    limit < 1
  ) {
    return [];
  }

  const terms = features(
    normalize(query)
      .replace(
        /\b(?:a|an|and|are|can|do|does|for|handle|happens|how|i|if|in|is|it|of|on|or|see|the|to|what|when|where|why|will|with)\b/gu,
        " "
      )
      .replace(
        /请问|帮我|告诉我|为什么|怎么(?:办|样|处理|工作)?|如何|什么|是否|哪些|可以|如果|会不会|会怎样|是多少|能不能|[的了是吗呢和与或]/gu,
        " "
      )
  );
  if (!terms.words.size) {
    return [];
  }

  const ranked: { chunk: RetrievedChunk; score: number }[] = [];
  const ids = new Set<string>();
  const seen = new Set<string>();
  for (const chunk of passages) {
    const text = typeof chunk?.content === "string" ? chunk.content.trim() : "";
    if (!text || ids.has(chunk.chunkId) || seen.has(text)) {
      continue;
    }
    ids.add(chunk.chunkId);
    seen.add(text);

    const body = features(normalize(text));
    const hits = overlap(terms.words, body.words);
    const phrases = overlap(terms.pairs, body.pairs);
    // Require two distinct hits for multi-word questions. A phrase can
    // identify one topic in a longer query; two scattered words provide little evidence.
    const coverage = hits / terms.words.size;
    if (
      hits < Math.min(2, terms.words.size) ||
      coverage < 0.25 ||
      (hits === 2 && phrases === 0 && coverage <= 0.5)
    ) {
      continue;
    }
    const title = features(
      normalize(chunk.fileName?.replace(/\.[^.]+$/u, "") ?? "")
    );
    // Reward adjacent terms. A filename alone cannot qualify a passage.
    const score = hits + phrases + 0.25 * overlap(terms.words, title.words);
    ranked.push({ chunk, score });
  }

  // Avoid filling the list with weak matches when a much closer phrase exists.
  ranked.sort((left, right) => right.score - left.score);
  const minimum = (ranked[0]?.score ?? 0) / 2;
  return ranked
    .filter(({ score }) => score >= minimum)
    .slice(0, limit)
    .map(({ chunk }) => structuredClone(chunk));
}
