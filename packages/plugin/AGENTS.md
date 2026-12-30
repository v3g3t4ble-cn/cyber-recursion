# Plugin Package Guide

- The server SDK supports Effect and Promise APIs. Keep the published `src/tui/` entry point for compatibility.
- In the Effect version, every domain must extend the corresponding Effect API client interface from `@opencode/client/effect/api`.
- Do not redefine functions that already exist on the Effect API client interface.
- Plugin domains add only the additional functions that make sense in the plugin context.
- `gui-experimental/` ships a compatibility snapshot of the Psychoscript 1.23 contract. Keep `opencode.d.ts`, `types/plugin.d.ts`, `types/ui.d.ts`, and `plugin.schema.json` in source control alongside `tsconfig.json`. The generated files came from commit `480524335190a3c8df69a3506d19577f4d3e7556`. Preserve them byte for byte.
- Scope `@opencode/plugin/gui-experimental/tsconfig.json` to the plugin folder so its ambient declarations stay local.
- Keep the GUI editor files out of the runtime module map in `src/runtime-modules.ts`.
