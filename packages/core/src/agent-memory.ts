export * as AgentMemory from "./agent-memory.js"

import { Agent } from "@opencode/schema/agent"
import { SessionMessage } from "@opencode/schema/session-message"
import { and, desc, eq, sql } from "drizzle-orm"
import { Clock, Effect, Schema } from "effect"
import { AgentMemoryTable } from "./agent-memory/sql.js"
import { Database } from "./database/database.js"
import { Session } from "./session.js"

export const Scope = Schema.Literals(["private", "network", "workspace"])
type Scope = typeof Scope.Type

const scope = Schema.optionalKey(Scope).annotate({
  description:
    "private (default): this agent in this session. network: this session tree. workspace: all sessions in this project directory and workspace.",
})
const Key = Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(128))
const Kind = Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(48))
const Version = Schema.String.check(Schema.isUUID())

export const Remember = Schema.Struct({
  scope,
  key: Key,
  kind: Schema.optionalKey(Kind).annotate({
    description: "Category such as decision, experience or preference. Defaults to note.",
  }),
  content: Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(2048)),
  version: Schema.optionalKey(Version).annotate({
    description: "Omit to create. To revise, pass the current version from recall.",
  }),
})

export const Recall = Schema.Struct({
  scope,
  key: Schema.optionalKey(Key).annotate({ description: "Exact key." }),
  kind: Schema.optionalKey(Kind),
  query: Schema.optionalKey(Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(256))).annotate({
    description: "Literal substring in the key or content, case insensitive for ASCII.",
  }),
  limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10 }))),
  offset: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
})

export const Forget = Schema.Struct({ scope, key: Key, version: Version })

export const Entry = Schema.Struct({
  scope: Scope,
  key: Schema.String,
  kind: Schema.String,
  content: Schema.String,
  version: Version,
  agent: Agent.ID,
  sessionID: Session.ID,
  messageID: SessionMessage.ID,
  createdAt: Schema.Number,
  updatedAt: Schema.Number,
})

type Actor = Pick<typeof Entry.Type, "sessionID" | "agent" | "messageID">

class Conflict extends Schema.TaggedError<Conflict>()("AgentMemory.Conflict", { key: Schema.String }) {
  override get message() {
    return `Memory "${this.key}" already exists, has changed or was removed. Recall the key in the same scope before retrying.`
  }
}

export const make = Effect.gen(function* () {
  const database = yield* Database.Service
  const sessions = yield* Session.Service
  const db = database.db

  // Resolve ownership from the caller. Agent names alone are shared by unrelated sessions.
  const address = Effect.fn("AgentMemory.address")(function* (actor: Actor, scope: Scope = "private") {
    const session = yield* sessions.get(actor.sessionID)
    if (scope === "private")
      return { scope, owner: session.id, namespace: JSON.stringify([scope, session.id, actor.agent]) }
    if (scope === "network") {
      let root = session
      while (root.parentID) root = yield* sessions.get(root.parentID)
      return { scope, owner: root.id, namespace: JSON.stringify([scope, root.id]) }
    }
    // The same project can have multiple local checkouts, and unrelated directories can share a global project ID.
    return {
      scope,
      owner: null,
      namespace: JSON.stringify([scope, session.projectID, session.location.workspaceID, session.location.directory]),
    }
  })

  const remember = Effect.fn("AgentMemory.remember")(function* (actor: Actor, input: typeof Remember.Type) {
    const space = yield* address(actor, input.scope)
    const update = {
      content: input.content,
      kind: input.kind,
      agent: actor.agent,
      session_id: actor.sessionID,
      message_id: actor.messageID,
      time_updated: yield* Clock.currentTimeMillis,
      version: crypto.randomUUID(),
    }
    // Compare and replace in one statement so a second writer cannot discard a peer's revision.
    const row = input.version
      ? yield* db
          .update(AgentMemoryTable)
          .set(update)
          .where(match(space.namespace, input.key, input.version))
          .returning()
          .get()
          .pipe(Effect.orDie)
      : yield* db
          .insert(AgentMemoryTable)
          .values({
            ...update,
            namespace: space.namespace,
            owner_session_id: space.owner,
            key: input.key,
            kind: input.kind ?? "note",
            time_created: update.time_updated,
          })
          .onConflictDoNothing()
          .returning()
          .get()
          .pipe(Effect.orDie)
    if (!row) return yield* new Conflict({ key: input.key })
    return entry(space.scope, row)
  })

  const recall = Effect.fn("AgentMemory.recall")(function* (actor: Actor, input: typeof Recall.Type) {
    const space = yield* address(actor, input.scope)
    const limit = input.limit ?? 5
    const rows = yield* db
      .select()
      .from(AgentMemoryTable)
      .where(
        and(
          eq(AgentMemoryTable.namespace, space.namespace),
          input.key ? eq(AgentMemoryTable.key, input.key) : undefined,
          input.kind ? eq(AgentMemoryTable.kind, input.kind) : undefined,
          input.query
            ? sql`(instr(lower(${AgentMemoryTable.key}), lower(${input.query})) > 0 or instr(lower(${AgentMemoryTable.content}), lower(${input.query})) > 0)`
            : undefined,
        ),
      )
      .orderBy(desc(AgentMemoryTable.time_updated), desc(AgentMemoryTable.key))
      .limit(limit + 1)
      .offset(input.offset ?? 0)
      .all()
      .pipe(Effect.orDie)
    return {
      entries: rows.slice(0, limit).map((row) => entry(space.scope, row)),
      next: rows.length > limit ? (input.offset ?? 0) + limit : null,
    }
  })

  const forget = Effect.fn("AgentMemory.forget")(function* (actor: Actor, input: typeof Forget.Type) {
    const space = yield* address(actor, input.scope)
    const row = yield* db
      .delete(AgentMemoryTable)
      .where(match(space.namespace, input.key, input.version))
      .returning({ key: AgentMemoryTable.key })
      .get()
      .pipe(Effect.orDie)
    if (!row) return yield* new Conflict({ key: input.key })
    return { scope: space.scope, key: row.key }
  })

  return { remember, recall, forget }
})

function match(namespace: string, key: string, version: string) {
  return and(
    eq(AgentMemoryTable.namespace, namespace),
    eq(AgentMemoryTable.key, key),
    eq(AgentMemoryTable.version, version),
  )
}

function entry(scope: Scope, row: typeof AgentMemoryTable.$inferSelect) {
  return {
    scope,
    key: row.key,
    kind: row.kind,
    content: row.content,
    version: row.version,
    agent: row.agent,
    sessionID: row.session_id,
    messageID: row.message_id,
    createdAt: row.time_created,
    updatedAt: row.time_updated,
  }
}
