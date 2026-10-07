import assert from "node:assert/strict";
import test from "node:test";

import { evidenceTokens, matchesEvidence } from "../src/evidence-match";

const evidence =
  "We expect to incur costs of approximately $700 million in connection with separating Upjohn, of which approximately 90% has been incurred since inception\nand through the second quarter of 2023. These charges include costs and expenses related to separation of legal entities and transaction costs.";

test("exact passages still match after punctuation and case changes", () => {
  assert.equal(
    matchesEvidence("Submit—within SEVEN days!", "submit within seven days"),
    true
  );
});

test("a passage split across two chunks matches through its sentences", () => {
  const firstHalf =
    "Upjohn separation. We expect to incur costs of approximately $700 million in connection with separating Upjohn, of which approximately 90% has been incurred since inception and through the second quarter of 2023.";
  const secondHalf =
    "These charges include costs and expenses related to separation of legal entities and transaction costs. Other matters follow.";

  assert.equal(matchesEvidence(firstHalf, evidence), true);
  assert.equal(matchesEvidence(secondHalf, evidence), true);
});

test("parsing noise inside the passage does not break the match", () => {
  const parsed =
    "We expect to incur costs of approximately $ 700 million in connection with separating Upjohn, of which approximately 90 % has been incurred since inception | Pfizer Inc. Q2 2023 Form 10-Q | and through the second quarter of 2023.";

  assert.equal(matchesEvidence(parsed, evidence), true);
});

test("a chunk on the same topic without the evidence does not match", () => {
  assert.equal(
    matchesEvidence(
      "Pfizer completed the spin-off of Upjohn and combined it with Mylan to form Viatris in November 2020.",
      evidence
    ),
    false
  );
});

test("short evidence must match exactly instead of by token overlap", () => {
  assert.equal(
    matchesEvidence("October 15, 2026 pilot", "15 October 2026."),
    false
  );
  assert.equal(
    matchesEvidence("launches on 15 October 2026.", "15 October 2026."),
    true
  );
});

test("Chinese evidence is compared with character bigrams", () => {
  assert.deepEqual(evidenceTokens("工作日故障"), [
    "工作",
    "作日",
    "日故",
    "故障",
  ]);
  assert.equal(
    matchesEvidence(
      "北辰试点：服务目标为工作日\n故障响应时间不超过30分钟（节假日除外）。",
      "服务目标为工作日故障响应时间不超过 30 分钟"
    ),
    true
  );
  assert.equal(
    matchesEvidence(
      "北辰试点的移动端将在第二阶段上线。",
      "服务目标为工作日故障响应时间不超过 30 分钟"
    ),
    false
  );
});

test("mixed Chinese and English evidence keeps the English words", () => {
  assert.deepEqual(evidenceTokens("Hooks管理30台"), [
    "hooks",
    "30",
    "管理",
    "台",
  ]);
  assert.equal(
    matchesEvidence(
      "集群新增 A100-80G 显卡共 30 台，用于 GPT-4o 推理服务。",
      "集群新增A100-80G显卡共30台，用于GPT-4o推理服务"
    ),
    true
  );
});
