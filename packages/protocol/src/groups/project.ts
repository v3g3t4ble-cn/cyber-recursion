import { Project } from "@opencode/schema/project"
import { Schema, SchemaGetter, Struct } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { ProjectNotFoundError, ServiceUnavailableError } from "../errors.js"

const root = "/api/project"
const UpdatePayload = Schema.Struct(Struct.omit(Project.UpdateInput.fields, ["projectID"]))
const BooleanFromString = Schema.Literals(["true", "false"]).pipe(
  Schema.decodeTo(Schema.Boolean, {
    decode: SchemaGetter.transform((value) => value === "true"),
    encode: SchemaGetter.transform((value): "true" | "false" => (value ? "true" : "false")),
  }),
)

export const ProjectGroup = HttpApiGroup.make("server.project")
  .add(
    HttpApiEndpoint.get("project.overview", "/api/experimental/project", {
      success: Schema.Array(
        Schema.Struct({
          project: Project.Info,
          managed: Schema.Boolean,
          tasks: Schema.Int,
        }),
      ),
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.project.overview",
        summary: "List workbench projects",
        description:
          "Experimental: may change without compatibility guarantees. List visible projects, whether their directories were allocated by the server, and the number of unarchived top-level tasks in each canonical directory.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("project.create", "/api/experimental/project", {
      payload: Schema.Struct({
        name: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(80)),
      }),
      success: Project.Info,
      error: ServiceUnavailableError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.project.create",
        summary: "Create a managed project",
        description:
          "Experimental: may change without compatibility guarantees. Allocate a new local working directory and register the project. The name is a display label only.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("project.list", root, {
      query: Schema.Struct({
        archived: BooleanFromString.pipe(Schema.optional).annotateKey({
          description: "Set to true to include archived projects.",
        }),
      }),
      success: Schema.Array(Project.Info),
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "project.list",
        summary: "List projects",
        description: "List known projects. Archived projects are excluded unless archived=true.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.patch("project.update", `${root}/:projectID`, {
      params: { projectID: Project.ID },
      payload: UpdatePayload,
      success: Project.Info,
      error: ProjectNotFoundError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "project.update",
        summary: "Update project",
        description: "Update the project canonical directory, display metadata, and workspace commands.",
      }),
    ),
  )
  .annotateMerge(
    OpenApi.annotations({
      title: "project",
      description: "Project routes.",
    }),
  )
