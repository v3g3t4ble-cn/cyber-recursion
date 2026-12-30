export * as ProjectManager from "./manager.js"

import { makeGlobalNode } from "@opencode/util/effect/app-node"
import { FSUtil } from "@opencode/util/fs-util"
import { Global } from "@opencode/util/global"
import { and, count, isNull } from "drizzle-orm"
import { Context, Effect, Layer, Schema } from "effect"
import path from "path"
import { Database } from "../database/database.js"
import { EnvironmentHost } from "../environment/host.js"
import { Project } from "../project.js"
import { AbsolutePath } from "../schema.js"
import { SessionTable } from "../session/sql.js"

export class Unavailable extends Schema.TaggedError<Unavailable>()("ProjectManager.Unavailable", {
  message: Schema.String,
}) {}

export class Service extends Context.Service<
  Service,
  {
    readonly overview: () => Effect.Effect<ReadonlyArray<{ project: Project.Info; managed: boolean; tasks: number }>>
    readonly create: (name: string) => Effect.Effect<Project.Info, Unavailable>
  }
>()("@opencode/ProjectManager") {}

export const node = makeGlobalNode({
  service: Service,
  deps: [Project.node, Global.node, FSUtil.node, EnvironmentHost.node, Database.node],
  layer: Layer.effect(
    Service,
    Effect.gen(function* () {
      const host = yield* EnvironmentHost.Service
      const global = yield* Global.Service
      const fs = yield* FSUtil.Service
      const projects = yield* Project.Service
      const database = yield* Database.Service
      const data = yield* fs.resolve(global.data)
      const root = yield* fs.resolve(Project.managedRoot(data))
      const config = yield* fs.resolve(global.config)

      const overview = Effect.fn("ProjectManager.overview")(function* () {
        const items = yield* projects.list()
        // The workbench opens a directory and lists its root tasks, including when a repository has multiple clones.
        const rows = yield* database.db
          .select({ directory: SessionTable.directory, tasks: count() })
          .from(SessionTable)
          .where(and(isNull(SessionTable.parent_id), isNull(SessionTable.time_archived)))
          .groupBy(SessionTable.directory)
          .all()
          .pipe(Effect.orDie)
        const counts = new Map(rows.map((row) => [row.directory, row.tasks]))
        return items
          .filter((project) => project.id !== Project.ID.global && project.canonical !== config)
          .map((project) => ({
            project,
            managed: Project.managedWorkspace(root, project.canonical) === project.canonical,
            tasks: counts.get(project.canonical) ?? 0,
          }))
      })

      const create = Effect.fn("ProjectManager.create")(function* (name: string) {
        if (!host.available) return yield* new Unavailable({ message: "This server has no local workspace storage" })
        // Names are editable labels. Only a server-generated UUID can select the directory.
        const directory = AbsolutePath.make(path.join(root, crypto.randomUUID()))
        yield* fs.ensureDir(root).pipe(
          Effect.andThen(fs.makeDirectory(directory, { mode: 0o700 })),
          Effect.mapError(() => new Unavailable({ message: "Unable to allocate a project directory" })),
        )
        const project = yield* projects.resolve(directory)
        return yield* projects
          .update({ projectID: project.id, name: name.trim() })
          .pipe(Effect.mapError(() => new Unavailable({ message: "Unable to register the project" })))
      })
      return Service.of({ create, overview })
    }),
  ),
})
