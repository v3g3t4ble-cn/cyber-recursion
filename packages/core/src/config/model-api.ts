export * as ConfigModelApi from "./model-api.js"

import { Config } from "@opencode/schema/config"
import { ConfigProvider } from "@opencode/schema/config/provider"
import { ModelApi } from "@opencode/schema/model-api"
import { Option, Schema } from "effect"
import type { Credential } from "../credential.js"

const adapters = {
  openai: "@opencode/ai/providers/openai-compatible",
  responses: "@opencode/ai/providers/openai-compatible/responses",
  anthropic: "@opencode/ai/providers/anthropic-compatible",
  gemini: "@opencode/ai/providers/google",
} satisfies Record<ModelApi.Format, string>

export const owns = (id: string) => /^model-api-[a-f0-9-]{36}$/.test(id)
const decode = Schema.decodeUnknownOption(ModelApi.Settings)

// Store the endpoint and its key together. Project only the public settings into the provider catalog.
export function settings(input: ModelApi.Settings): ModelApi.Settings | undefined {
  const url = URL.parse(input.baseURL.trim())
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    return
  const path = url.pathname.replace(/\/+$/, "")
  const endpoint = {
    openai: /\/chat\/completions$/i,
    responses: /\/responses$/i,
    anthropic: /\/messages$/i,
    gemini: /\/models\/[^/]+:(?:streamGenerateContent|generateContent)$/i,
  }[input.format]
  const baseURL = url.origin + path.replace(endpoint, "")
  const models = Array.from(new Set(input.models.map((id) => id.trim())))
  if (models.some((id) => !id || /[\s#?]/.test(id))) return
  return { baseURL, format: input.format, models }
}

export function info(row: Credential.Info): ModelApi.Info | undefined {
  if (!owns(row.integrationID) || row.value.type !== "key" || !row.value.key.trim()) return
  const metadata = Option.getOrUndefined(decode(row.value.metadata?.modelAPI))
  const input = metadata && settings(metadata)
  if (!input) return
  return { ...input, name: row.label, providerID: row.integrationID, credentialID: row.id }
}

export function list(rows: readonly Credential.Info[]) {
  // Credential.all orders the selected credential last within each integration.
  const active = new Map(rows.filter((row) => owns(row.integrationID)).map((row) => [row.integrationID, row]))
  return Array.from(active.values()).flatMap((row) => info(row) ?? [])
}

// Only this in-memory document is built from saved API connections. A config file
// cannot opt into the model catalog by copying the provider ID.
export class Document extends Config.Document.extend<Document>("Config.ModelApiDocument")({}) {}

export function document(connections: readonly ModelApi.Info[]) {
  const providers = Object.fromEntries(
    connections.map((connection) => {
      const format = connection.format === "responses" ? "openai" : connection.format
      const provider = new ConfigProvider.Info({
        name: connection.name,
        package: adapters[connection.format],
        settings: { baseURL: connection.baseURL },
        ...(connection.models.length
          ? { models: Object.fromEntries(connection.models.map((id) => [id, {}])) }
          : { discovery: new ConfigProvider.Discovery({ format }) }),
      })
      return [connection.providerID, provider]
    }),
  )
  return new Document({ type: "document", info: new Config.Info({ providers }) })
}
