# `@opencode/plugin`

The package provides the following OpenCode V2 plugin interfaces.

- `@opencode/plugin` — [Promise plugin API](./src/README.md)
- `@opencode/plugin/effect` — [Effect plugin API](./src/effect/README.md)
- `@opencode/plugin/rpc` — portable RPC contract definitions
- `@opencode/plugin/tui` — terminal plugin API retained for compatibility
- `@opencode/plugin/gui-experimental/*` — Psychoscript 1.23 declarations and manifest schema for existing GUI plugins

## Editor support for existing GUI plugins

The package includes a snapshot of the Psychoscript authoring files. The web app does not run Psychoscript plugins.

To enable IntelliSense, add a scoped `tsconfig.json` to the plugin folder. This keeps the ambient declarations local to the plugin.

```json
// gui/tsconfig.json
{
  "extends": "@opencode/plugin/gui-experimental/tsconfig.json"
}
```

In `plugin.toml`, set `#:schema` to the relative path of the bundled JSON schema for completion and validation.

```toml
#:schema ../node_modules/@opencode/plugin/gui-experimental/plugin.schema.json
id = "my-plugin"
name = "My Plugin"
version = "0.1.0"
contract = "1.23"
```

## Packaging And Runtime `effect`

When the OpenCode CLI loads server plugins, it resolves imports of `effect`, exported `effect/*` subpaths, and `@opencode/plugin` entrypoints (including imports from dependencies inside a plugin's `node_modules`) to the host's runtime module instances so fibers, loggers, and `Schema` parsers share one copy.

- Declare `"effect": "^4.0.0"` as a `peerDependency` (and `devDependency` for local type-checking and testing) rather than a bundled runtime dependency.
- Do not bundle `effect` into published plugin files; if you build with a bundler, keep `effect` and `effect/*` external. Two copies of `effect` do not share fiber, logger, or `Schema` internals.
- Plugins and their `node_modules` dependencies always receive OpenCode's host `effect` instance. Use `effect` APIs and module paths compatible with the OpenCode release you target; dependencies built on another `effect` major (such as Effect 3) are not supported.
- Only public `effect` subpaths are provided. A plugin that imports one of Effect's private `internal` modules fails to load with an error naming the path.
- The compiled OpenCode binary does not include the Scalar and Swagger UI assets used by Effect's HTTP API docs pages; serving those pages from a plugin shows a notice instead.
