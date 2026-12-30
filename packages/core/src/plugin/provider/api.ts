import { define } from "@opencode/plugin/effect/plugin"
import { Effect } from "effect"
import { Config } from "../../config.js"
import { ConfigModelApi } from "../../config/model-api.js"
import { ConfigProviderPlugin } from "../../config/plugin/provider.js"
import { GatewayDiscoveryPlugin } from "./discovery.js"

// Runs after external registrations and before policy. The provider and discovery
// transforms must see the same credential-backed documents, including on reload.
export const ModelApiPlugin = define({
  id: "opencode.provider.api",
  effect: Effect.fn(function* (ctx) {
    const config = yield* Config.Service
    const connections = Config.Service.of({
      ...config,
      entries: () =>
        config
          .entries()
          .pipe(Effect.map((entries) => entries.filter((entry) => entry instanceof ConfigModelApi.Document))),
    })
    yield* ctx.provider.transform((editor) => {
      for (const record of editor.list()) editor.remove(record.provider.id)
    })
    yield* ConfigProviderPlugin.Plugin.effect(ctx).pipe(Effect.provideService(Config.Service, connections))
    yield* GatewayDiscoveryPlugin.effect(ctx).pipe(Effect.provideService(Config.Service, connections))
    const runSync = Effect.runSyncWith(yield* Effect.context())
    yield* ctx.agent.transform((editor) => {
      const saved = new Set(
        runSync(connections.entries()).flatMap((entry) =>
          entry.type === "document" ? Object.keys(entry.info.providers ?? {}) : [],
        ),
      )
      for (const agent of editor.list()) {
        if (agent.model && !saved.has(agent.model.providerID))
          editor.update(agent.id, (draft) => {
            delete draft.model
          })
      }
    })
  }),
})
