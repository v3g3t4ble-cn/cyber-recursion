import { ConfigModelApi } from "@opencode/core/config/model-api"
import { Credential } from "@opencode/core/credential"
import { FileSystem } from "@opencode/core/filesystem"
import { Integration } from "@opencode/core/integration"
import { Location } from "@opencode/core/location"
import { LocationServiceMap } from "@opencode/core/location-service-map"
import { AbsolutePath } from "@opencode/core/schema"
import { ConflictError, InvalidRequestError } from "@opencode/protocol/errors"
import { Global } from "@opencode/util/global"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"
import { requireConnectable } from "./integration"

export const CredentialHandler = HttpApiBuilder.group(Api, "server.credential", (handlers) =>
  Effect.gen(function* () {
    const global = yield* Global.Service
    const locations = yield* LocationServiceMap.Service
    // Credentials are global, so `integration.connect` is read from the global config Location, which carries managed
    // policy, the Console document, and user config.
    const services = locations.get(Location.Ref.make({ directory: AbsolutePath.make(global.config) }))
    return handlers
      .handle(
        "credential.model.list",
        Effect.fnUntraced(function* () {
          const credential = yield* Credential.Service
          return { data: ConfigModelApi.list(yield* credential.all()) }
        }),
      )
      .handle(
        "credential.model.save",
        Effect.fnUntraced(function* (ctx) {
          const input = ctx.payload
          const settings = ConfigModelApi.settings(input)
          if (!settings) return yield* new InvalidRequestError({ message: "Invalid model API URL or model ID" })
          const credential = yield* Credential.Service
          const row = input.credentialID !== undefined ? yield* credential.get(input.credentialID) : undefined
          const previous = row && ConfigModelApi.info(row)
          if (input.credentialID !== undefined && !previous)
            return yield* new InvalidRequestError({ message: "Unknown model API connection", field: "credentialID" })
          // Give a different endpoint its own identity. Already running requests still reference the old provider.
          const same = previous?.baseURL === settings.baseURL && previous.format === settings.format
          const integrationID = same ? previous.providerID : Integration.ID.make("model-api-" + crypto.randomUUID())
          yield* requireConnectable(integrationID).pipe(
            Effect.provide(services),
            Effect.catchIf((error) => error instanceof FileSystem.DirectoryNotFoundError, Effect.die),
          )
          const key = input.apiKey?.trim() || (same && row?.value.type === "key" ? row.value.key : undefined)
          if (!key || /[\r\n]/.test(key))
            return yield* new InvalidRequestError({
              message: "A valid API key is required for this endpoint",
              field: "apiKey",
            })
          const label = input.name?.trim() || new URL(settings.baseURL).host
          const value = Credential.Key.make({ type: "key", key, metadata: { modelAPI: settings } })
          if (same) {
            yield* credential.update(previous.credentialID, { value, label, notify: true })
            return { data: { ...previous, ...settings, name: label } }
          }
          const created = yield* credential.create({ integrationID, value, label })
          if (previous) yield* credential.remove(previous.credentialID)
          return { data: { ...settings, credentialID: created.id, providerID: integrationID, name: label } }
        }),
      )
      .handle(
        "credential.list",
        Effect.fnUntraced(function* () {
          const credential = yield* Credential.Service
          return { data: entries(yield* credential.all()) }
        }),
      )
      .handle(
        "credential.create",
        Effect.fnUntraced(function* (ctx) {
          yield* requireConnectable(ctx.payload.integrationID).pipe(
            Effect.provide(services),
            // The global config directory always exists.
            Effect.catchIf((error) => error instanceof FileSystem.DirectoryNotFoundError, Effect.die),
          )
          const credential = yield* Credential.Service
          if (ctx.payload.id && (yield* credential.get(ctx.payload.id)))
            return yield* new ConflictError({
              resource: ctx.payload.id,
              message: `Credential already exists: ${ctx.payload.id}`,
            })
          const created = yield* credential.create(ctx.payload)
          const entry = entries(yield* credential.list(created.integrationID)).find((item) => item.id === created.id)
          return { data: entry ?? { ...created, active: false } }
        }),
      )
      .handle(
        "credential.update",
        Effect.fnUntraced(function* (ctx) {
          const credential = yield* Credential.Service
          yield* credential.update(ctx.params.credentialID, { label: ctx.payload.label })
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "credential.activate",
        Effect.fnUntraced(function* (ctx) {
          const credential = yield* Credential.Service
          yield* credential.activate(ctx.params.credentialID)
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "credential.remove",
        Effect.fnUntraced(function* (ctx) {
          // Removal goes through Integration so a sign-in method can revoke the credential remotely first.
          // The global config directory always exists.
          const integrations = yield* Integration.Service.pipe(Effect.provide(services), Effect.orDie)
          yield* integrations.connection.remove(ctx.params.credentialID)
          return HttpApiSchema.NoContent.make()
        }),
      )
  }),
)

// Credential listings order each integration's selected credential last.
function entries(credentials: Credential.Info[]) {
  const selected = new Map(credentials.map((item) => [item.integrationID, item.id]))
  return credentials.map((item) => ({
    id: item.id,
    integrationID: item.integrationID,
    label: item.label,
    active: selected.get(item.integrationID) === item.id,
    value: item.value,
  }))
}
