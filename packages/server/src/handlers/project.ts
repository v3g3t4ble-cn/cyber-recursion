import { Project } from "@opencode/core/project"
import { ProjectManager } from "@opencode/core/project/manager"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { ProjectNotFoundError, ServiceUnavailableError } from "@opencode/protocol/errors"

export const ProjectHandler = HttpApiBuilder.group(Api, "server.project", (handlers) =>
  handlers
    .handle("project.overview", () => ProjectManager.Service.use((manager) => manager.overview()))
    .handle("project.create", (ctx) =>
      ProjectManager.Service.use((manager) => manager.create(ctx.payload.name)).pipe(
        Effect.mapError((error) => new ServiceUnavailableError({ service: "project", message: error.message })),
      ),
    )
    .handle("project.list", (ctx) => Project.Service.use((project) => project.list(ctx.query)))
    .handle("project.update", (ctx) =>
      Project.Service.use((project) =>
        project.update({ ...ctx.payload, projectID: ctx.params.projectID }).pipe(
          Effect.mapError(
            () =>
              new ProjectNotFoundError({
                projectID: ctx.params.projectID,
                message: `Project not found: ${ctx.params.projectID}`,
              }),
          ),
        ),
      ),
    ),
)
