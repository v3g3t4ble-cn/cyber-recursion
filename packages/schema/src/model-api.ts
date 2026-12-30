export * as ModelApi from "./model-api.js"

import { Schema } from "effect"
import { Credential } from "./credential.js"
import { IntegrationID } from "./integration-id.js"
import { optional } from "./schema.js"

export const Format = Schema.Literals(["openai", "responses", "anthropic", "gemini"]).annotate({
  identifier: "ModelApi.Format",
})
export type Format = typeof Format.Type

export const Settings = Schema.Struct({
  baseURL: Schema.NonEmptyString,
  format: Format,
  models: Schema.Array(Schema.NonEmptyString),
}).annotate({ identifier: "ModelApi.Settings" })
export type Settings = typeof Settings.Type

export const Info = Schema.Struct({
  ...Settings.fields,
  credentialID: Credential.ID,
  providerID: IntegrationID,
  name: Schema.String,
}).annotate({ identifier: "ModelApi.Info" })
export type Info = typeof Info.Type

export const Save = Schema.Struct({
  ...Settings.fields,
  credentialID: Credential.ID.pipe(optional),
  name: Schema.String.pipe(optional),
  apiKey: Schema.String.pipe(optional),
}).annotate({ identifier: "ModelApi.Save" })
