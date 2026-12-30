import type { Agent } from "@opencode/schema/agent"
import type { Session } from "@opencode/schema/session"
import type { SessionMessage } from "@opencode/schema/session-message"
import { index, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core"
import { Timestamps } from "../database/schema.sql.js"
import { SessionTable } from "../session/sql.js"

export const AgentMemoryTable = sqliteTable(
  "agent_memory",
  {
    namespace: text().notNull(),
    key: text().notNull(),
    // Private notes follow the session, shared notes follow the root. Workspace notes outlive both.
    owner_session_id: text()
      .$type<Session.ID>()
      .references(() => SessionTable.id, { onDelete: "cascade" }),
    kind: text().notNull(),
    content: text().notNull(),
    version: text().notNull(),
    agent: text().$type<Agent.ID>().notNull(),
    session_id: text().$type<Session.ID>().notNull(),
    message_id: text().$type<SessionMessage.ID>().notNull(),
    ...Timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.namespace, table.key] }),
    index("agent_memory_recent_idx").on(table.namespace, table.time_updated, table.key),
    index("agent_memory_owner_idx").on(table.owner_session_id),
  ],
)
