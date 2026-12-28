import type { InferSelectModel } from "drizzle-orm";
import { sql } from "drizzle-orm";
import {
  boolean,
  foreignKey,
  index,
  integer,
  json,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  varchar,
  vector,
} from "drizzle-orm/pg-core";

export const user = pgTable("User", {
  id: uuid("id").primaryKey().notNull().defaultRandom(),
  email: varchar("email", { length: 64 }).notNull(),
  password: varchar("password", { length: 64 }),
});

export type User = InferSelectModel<typeof user>;

export const knowledgeCollection = pgTable("KnowledgeCollection", {
  id: uuid("id").primaryKey().notNull().defaultRandom(),
  userId: uuid("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  kind: varchar("kind", { enum: ["chat", "project"] }).notNull(),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
});

export type KnowledgeCollection = InferSelectModel<typeof knowledgeCollection>;

export const project = pgTable(
  "Project",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    userId: uuid("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    collectionId: uuid("collectionId")
      .notNull()
      .unique()
      .references(() => knowledgeCollection.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (table) => ({
    userUpdatedIdx: index("project_user_updated_idx").on(
      table.userId,
      table.updatedAt
    ),
  })
);

export type Project = InferSelectModel<typeof project>;

export const chat = pgTable("Chat", {
  id: uuid("id").primaryKey().notNull().defaultRandom(),
  createdAt: timestamp("createdAt").notNull(),
  title: text("title").notNull(),
  userId: uuid("userId")
    .notNull()
    .references(() => user.id),
  projectId: uuid("projectId").references(() => project.id, {
    onDelete: "set null",
  }),
  collectionId: uuid("collectionId")
    .notNull()
    .unique()
    .references(() => knowledgeCollection.id, { onDelete: "cascade" }),
  visibility: varchar("visibility", { enum: ["public", "private"] })
    .notNull()
    .default("private"),
});

export type Chat = InferSelectModel<typeof chat>;

// DEPRECATED: The following schema is deprecated and will be removed in the future.
// Read the migration guide at https://chatbot.dev/docs/migration-guides/message-parts
export const messageDeprecated = pgTable("Message", {
  id: uuid("id").primaryKey().notNull().defaultRandom(),
  chatId: uuid("chatId")
    .notNull()
    .references(() => chat.id),
  role: varchar("role").notNull(),
  content: json("content").notNull(),
  createdAt: timestamp("createdAt").notNull(),
});

export type MessageDeprecated = InferSelectModel<typeof messageDeprecated>;

export const message = pgTable("Message_v2", {
  id: uuid("id").primaryKey().notNull().defaultRandom(),
  chatId: uuid("chatId")
    .notNull()
    .references(() => chat.id),
  role: varchar("role").notNull(),
  parts: json("parts").notNull(),
  attachments: json("attachments").notNull(),
  createdAt: timestamp("createdAt").notNull(),
});

export type DBMessage = InferSelectModel<typeof message>;

// DEPRECATED: The following schema is deprecated and will be removed in the future.
// Read the migration guide at https://chatbot.dev/docs/migration-guides/message-parts
export const voteDeprecated = pgTable(
  "Vote",
  {
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id),
    messageId: uuid("messageId")
      .notNull()
      .references(() => messageDeprecated.id),
    isUpvoted: boolean("isUpvoted").notNull(),
  },
  (table) => {
    return {
      pk: primaryKey({ columns: [table.chatId, table.messageId] }),
    };
  }
);

export type VoteDeprecated = InferSelectModel<typeof voteDeprecated>;

export const vote = pgTable(
  "Vote_v2",
  {
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id),
    messageId: uuid("messageId")
      .notNull()
      .references(() => message.id),
    isUpvoted: boolean("isUpvoted").notNull(),
  },
  (table) => {
    return {
      pk: primaryKey({ columns: [table.chatId, table.messageId] }),
    };
  }
);

export type Vote = InferSelectModel<typeof vote>;

export const document = pgTable(
  "Document",
  {
    id: uuid("id").notNull().defaultRandom(),
    createdAt: timestamp("createdAt").notNull(),
    title: text("title").notNull(),
    content: text("content"),
    kind: varchar("text", { enum: ["text", "code", "image", "sheet"] })
      .notNull()
      .default("text"),
    userId: uuid("userId")
      .notNull()
      .references(() => user.id),
  },
  (table) => {
    return {
      pk: primaryKey({ columns: [table.id, table.createdAt] }),
    };
  }
);

export type Document = InferSelectModel<typeof document>;

export const suggestion = pgTable(
  "Suggestion",
  {
    id: uuid("id").notNull().defaultRandom(),
    documentId: uuid("documentId").notNull(),
    documentCreatedAt: timestamp("documentCreatedAt").notNull(),
    originalText: text("originalText").notNull(),
    suggestedText: text("suggestedText").notNull(),
    description: text("description"),
    isResolved: boolean("isResolved").notNull().default(false),
    userId: uuid("userId")
      .notNull()
      .references(() => user.id),
    createdAt: timestamp("createdAt").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.id] }),
    documentRef: foreignKey({
      columns: [table.documentId, table.documentCreatedAt],
      foreignColumns: [document.id, document.createdAt],
    }),
  })
);

export type Suggestion = InferSelectModel<typeof suggestion>;

export const stream = pgTable(
  "Stream",
  {
    id: uuid("id").notNull().defaultRandom(),
    chatId: uuid("chatId").notNull(),
    createdAt: timestamp("createdAt").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.id] }),
    chatRef: foreignKey({
      columns: [table.chatId],
      foreignColumns: [chat.id],
    }),
  })
);

export type Stream = InferSelectModel<typeof stream>;

export const userProfile = pgTable("UserProfile", {
  id: uuid("id")
    .primaryKey()
    .notNull()
    .references(() => user.id),
  displayName: varchar("displayName", { length: 100 }),
  avatarUrl: text("avatarUrl"),
  preferences: json("preferences").$type<{
    theme?: "light" | "dark" | "system";
    defaultModel?: string;
  }>(),
  updatedAt: timestamp("updatedAt").notNull(),
});

export type UserProfile = InferSelectModel<typeof userProfile>;

export const customProvider = pgTable("CustomProvider", {
  id: uuid("id").primaryKey().notNull().defaultRandom(),
  userId: uuid("userId")
    .notNull()
    .references(() => user.id),
  name: varchar("name", { length: 100 }).notNull(),
  baseUrl: text("baseUrl").notNull(),
  apiKey: text("apiKey").notNull(),
  format: varchar("format", {
    enum: ["openai", "openai-chat", "anthropic", "alibaba"],
  })
    .notNull()
    .default("openai"),
  isEnabled: boolean("isEnabled").notNull().default(true),
  createdAt: timestamp("createdAt").notNull(),
  updatedAt: timestamp("updatedAt").notNull(),
});

export type CustomProvider = InferSelectModel<typeof customProvider>;

export const customModel = pgTable("CustomModel", {
  id: uuid("id").primaryKey().notNull().defaultRandom(),
  providerId: uuid("providerId")
    .notNull()
    .references(() => customProvider.id, { onDelete: "cascade" }),
  modelId: varchar("modelId", { length: 200 }).notNull(),
  displayName: varchar("displayName", { length: 200 }).notNull(),
  isEnabled: boolean("isEnabled").notNull().default(true),
  createdAt: timestamp("createdAt").notNull(),
});

export type CustomModel = InferSelectModel<typeof customModel>;

export const documentResource = pgTable(
  "DocumentResource",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    userId: uuid("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    fileName: text("fileName").notNull(),
    fileUrl: text("fileUrl").notNull(),
    fileType: varchar("fileType", { length: 20 }).notNull(),
    mimeType: text("mimeType").notNull(),
    fileSize: integer("fileSize").notNull(),
    contentHash: varchar("contentHash", { length: 64 }).notNull(),
    pipelineVersion: varchar("pipelineVersion", { length: 100 }).notNull(),
    status: varchar("status", {
      enum: [
        "draft",
        "queued",
        "parsing",
        "chunking",
        "embedding",
        "indexing",
        "ready",
        "failed",
        "cancelled",
      ],
    })
      .notNull()
      .default("draft"),
    errorMessage: text("errorMessage"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (table) => ({
    ownerHashIdx: index("resource_owner_hash_idx").on(
      table.userId,
      table.contentHash
    ),
  })
);

export type DocumentResource = InferSelectModel<typeof documentResource>;

export const collectionResource = pgTable(
  "CollectionResource",
  {
    collectionId: uuid("collectionId")
      .notNull()
      .references(() => knowledgeCollection.id, { onDelete: "cascade" }),
    resourceId: uuid("resourceId")
      .notNull()
      .references(() => documentResource.id, { onDelete: "cascade" }),
    isEnabled: boolean("isEnabled").notNull().default(true),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.collectionId, table.resourceId] }),
    resourceIdx: index("collection_resource_resource_idx").on(table.resourceId),
  })
);

export type CollectionResource = InferSelectModel<typeof collectionResource>;

export const ingestionJob = pgTable(
  "IngestionJob",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    resourceId: uuid("resourceId")
      .notNull()
      .references(() => documentResource.id, { onDelete: "cascade" }),
    status: varchar("status", {
      enum: [
        "queued",
        "parsing",
        "chunking",
        "embedding",
        "indexing",
        "ready",
        "failed",
        "cancelled",
      ],
    })
      .notNull()
      .default("queued"),
    attempt: integer("attempt").notNull().default(0),
    progress: integer("progress").notNull().default(0),
    leaseExpiresAt: timestamp("leaseExpiresAt"),
    nextAttemptAt: timestamp("nextAttemptAt"),
    errorMessage: text("errorMessage"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (table) => ({
    resourceIdx: index("ingestion_job_resource_idx").on(table.resourceId),
    statusAttemptIdx: index("ingestion_job_status_attempt_idx").on(
      table.status,
      table.nextAttemptAt
    ),
  })
);

export type IngestionJob = InferSelectModel<typeof ingestionJob>;

export const documentChunk = pgTable(
  "DocumentChunk",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    resourceId: uuid("resourceId")
      .notNull()
      .references(() => documentResource.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    // Jieba-segmented copy of content for full-text search (null for chunks
    // indexed before segmentation; those fall back to the raw content)
    searchText: text("searchText"),
    embedding: vector("embedding", { dimensions: 1024 }),
    chunkIndex: integer("chunkIndex").notNull(),
    pageNumber: integer("pageNumber"), // Page number for citation (null for non-paginated docs)
    createdAt: timestamp("createdAt").notNull().defaultNow(),
  },
  (table) => ({
    // PostgreSQL full-text index; 'simple' keeps the application's jieba
    // segmentation as-is. Must match the expression used by lexicalSearch.
    searchTextIdx: index("chunk_search_text_idx").using(
      "gin",
      sql`to_tsvector('simple', coalesce(${table.searchText}, ${table.content}))`
    ),
  })
);

export type DocumentChunk = InferSelectModel<typeof documentChunk>;
