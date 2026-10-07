import assert from "node:assert/strict";
import test from "node:test";

import { buildTsQuery } from "./lexical-query";
import { buildSearchText, tokenizeQuery } from "./search-text";

test("buildTsQuery ORs English content words and drops stop words", () => {
  assert.equal(
    buildTsQuery("Does Corning have positive working capital?"),
    "'corning' | 'positive' | 'working' | 'capital'"
  );
});

test("buildTsQuery treats ampersands as punctuation and deduplicates", () => {
  assert.equal(
    buildTsQuery("Cash & Cash equivalents"),
    "'cash' | 'equivalents'"
  );
});

test("buildTsQuery segments Chinese and drops function words", () => {
  assert.equal(buildTsQuery("中国的首都是哪里？"), "'中国' | '首都'");
});

test("buildTsQuery returns an empty query for punctuation-only input", () => {
  assert.equal(buildTsQuery("?! &"), "");
});

test("buildTsQuery splits words on apostrophes", () => {
  assert.equal(buildTsQuery("O'Neil"), "'o' | 'neil'");
});

test("query terms are found in the indexed search text", () => {
  const searchText = new Set(
    buildSearchText("服务目标为工作日故障响应时间不超过 30 分钟").split(" ")
  );
  for (const term of tokenizeQuery(
    "北辰试点的工作日故障响应时间目标是多少？"
  )) {
    if (term !== "北辰" && term !== "试点") {
      assert.ok(searchText.has(term), `missing ${term}`);
    }
  }
});

test("search text keeps numbers whole instead of splitting digits", () => {
  assert.deepEqual(buildSearchText("不超过 30 分钟").split(" "), [
    "不",
    "超过",
    "30",
    "分钟",
  ]);
});

test("Latin words and numbers glued to Chinese stay whole", () => {
  const text = "使用React Hooks管理状态，A100-80G显卡共30台，GPT-4o的成本costs";
  const expected = [
    "使用",
    "react",
    "hooks",
    "管理",
    "状态",
    "a100",
    "80g",
    "显卡",
    "共",
    "30",
    "台",
    "gpt",
    "4o",
    "成本",
    "costs",
  ];
  assert.deepEqual(tokenizeQuery(text), expected);
  const indexed = new Set(buildSearchText(text).split(" "));
  for (const term of expected) {
    assert.ok(indexed.has(term), `missing ${term}`);
  }
});
