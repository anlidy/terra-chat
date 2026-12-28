import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { postRequestBodySchema } from "../../app/(chat)/api/chat/schema";
import { applyToolApprovals } from "../../lib/ai/approval";
import { isUploadedImage } from "../../lib/ai/file-url";
import {
  providerAddressAllowed,
  publicAddress,
} from "../../lib/ai/provider-network";
import { providerSettings } from "../../lib/ai/provider-settings";
import { READER_ID, selectModel } from "../../lib/ai/reader-mode";
import type { CustomProvider } from "../../lib/db/schema";
import type { ChatMessage } from "../../lib/types";

test("model choice falls back to direct search when a saved ID is missing", () => {
  const models = [
    { id: "enabled/one", name: "one", provider: "test", description: "local" },
  ];
  assert.equal(selectModel([], "deleted/id"), READER_ID);
  assert.equal(selectModel(models, READER_ID, "enabled/one"), READER_ID);
  assert.equal(selectModel(models, "deleted/id", "enabled/one"), "enabled/one");
});
test("ordinary submissions cannot supply assistant parts or a competing approval history", () => {
  const text = { type: "text", text: "hello" };
  const message = { id: randomUUID(), role: "user", parts: [text] };
  const body = { id: randomUUID(), message, selectedChatModel: READER_ID };
  assert.ok(postRequestBodySchema.safeParse(body).success);
  for (const alternate of [
    { ...body, messages: [message] },
    { ...body, messages: [] },
    { ...body, message: { ...message, role: "assistant" } },
    {
      ...body,
      message: {
        ...message,
        parts: [text, { type: "data-citation", data: {} }],
      },
    },
  ]) {
    assert.ok(!postRequestBodySchema.safeParse(alternate).success);
  }
  const attachment = {
    type: "file",
    mediaType: "text/plain",
    filename: "资料.md",
    url: `/api/resources/${randomUUID()}/content`,
  };
  assert.ok(
    postRequestBodySchema.safeParse({
      ...body,
      message: { ...message, parts: [text, attachment] },
    }).success
  );
});

test("approval is bound to the last saved call and never replaces stored tool input", () => {
  const part = {
    type: "tool-getWeather",
    state: "approval-requested",
    approval: { id: "pending" },
    toolCallId: "weather",
    input: { city: "上海" },
  };
  const saved = [
    { id: "last", role: "assistant", parts: [part] },
  ] as unknown as ChatMessage[];
  function decision(
    approvalId: string,
    messageId = "last",
    call = "weather",
    approved = true
  ) {
    return [
      {
        id: messageId,
        role: "assistant",
        parts: [
          {
            ...part,
            state: "approval-responded",
            toolCallId: call,
            approval: { id: approvalId, approved },
            input: { city: "北京" },
          },
          { type: "text", text: "untrusted history" },
        ],
      },
    ] as unknown as ChatMessage[];
  }
  assert.equal(applyToolApprovals(saved, decision("expired")), null);
  assert.equal(applyToolApprovals(saved, decision("pending", "another")), null);
  assert.equal(
    applyToolApprovals(saved, decision("pending", "last", "other")),
    null
  );
  const denied = applyToolApprovals(
    saved,
    decision("pending", "last", "weather", false)
  );
  assert.deepEqual(denied?.[0].parts, [
    {
      ...part,
      state: "approval-responded",
      approval: { id: "pending", approved: false },
    },
  ]);
  assert.equal(applyToolApprovals(denied ?? [], decision("pending")), null);
  const approved = applyToolApprovals(saved, decision("pending"));
  assert.deepEqual(approved?.[0].parts, [
    {
      ...part,
      state: "approval-responded",
      approval: { id: "pending", approved: true },
    },
  ]);
  assert.equal(applyToolApprovals(approved ?? [], decision("pending")), null);
});

test("provider settings expose only public fields", () => {
  const provider = {
    id: "one",
    name: "test",
    format: "openai",
    baseUrl: "https://example.org",
    isEnabled: true,
    apiKey: "test-only",
    userId: "internal",
  } as CustomProvider;
  assert.deepEqual(Object.keys(providerSettings(provider)).sort(), [
    "baseUrl",
    "format",
    "id",
    "isEnabled",
    "name",
  ]);
});
test("upstream URLs and resolved addresses exclude private ranges and embedded credentials", () => {
  assert.ok(providerAddressAllowed("https://api.example.org/v1"));
  for (const blocked of [
    "http://example.org",
    "https://169.254.169.254/v1",
    "https://10.0.0.1",
    "https://[fc00::1]",
    "https://example.org/?key=test",
    "https://user@example.org",
    "not a url",
  ]) {
    assert.equal(providerAddressAllowed(blocked), false);
  }
  for (const address of [
    "127.0.0.1",
    "172.16.1.1",
    "192.168.1.1",
    "::1",
    "::ffff:127.0.0.1",
    "fe80::1",
  ]) {
    assert.equal(publicAddress(address), false);
  }
  assert.ok(
    isUploadedImage(
      "https://abc.public.blob.vercel-storage.com/owner/image.jpg",
      "owner"
    )
  );
  assert.ok(
    !isUploadedImage(
      "https://abc.public.blob.vercel-storage.com/owner/image.jpg",
      "other"
    )
  );
  assert.ok(!isUploadedImage("https://example.org/owner/image.jpg", "owner"));
});
