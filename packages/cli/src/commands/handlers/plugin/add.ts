import { EOL } from "node:os"
import path from "node:path"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { Effect } from "effect"
import { applyEdits, modify, parse, type ParseError } from "jsonc-parser"
import { Global } from "@opencode/util/global"
import { Npm } from "@opencode/util/npm"
import { Host } from "@opencode/plugin/host"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { resolveConfigPath } from "../mcp/add"

export default Runtime.handler(
  Commands.commands.plugin.commands.add,
  Effect.fn("cli.plugin.add")(function* (input) {
    if (!(yield* Effect.promise(() => Npm.isInstallablePackage(input.package))))
      return yield* Effect.fail(new Error("Plugin target must be an npm registry package or Git package specifier"))
    const npm = yield* Npm.Service
    const installed = yield* npm.add(input.package)
    if (!Host.resolve(installed).server)
      return yield* Effect.fail(new Error(`Plugin package has no server entrypoint: ${input.package}`))
    const global = yield* Global.Service
    const configPath = yield* Effect.promise(() => resolveConfigPath(global.config))
    const changed = yield* Effect.promise(() => writePluginConfig(configPath, input.package))
    process.stdout.write(
      changed
        ? `Plugin "${input.package}" installed and added to ${configPath}${EOL}`
        : `Plugin "${input.package}" is already configured in ${configPath}${EOL}`,
    )
  }),
)

export async function writePluginConfig(configPath: string, spec: string) {
  const text = await readFile(configPath, "utf8").catch((error) => {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return "{}"
    throw error
  })
  const errors: ParseError[] = []
  const config: unknown = parse(text, errors, { allowTrailingComma: true })
  if (errors.length || typeof config !== "object" || config === null || Array.isArray(config))
    throw new Error(`Invalid global configuration: ${configPath}`)
  const plugins = "plugins" in config ? config.plugins : []
  if (!Array.isArray(plugins)) throw new Error(`Invalid plugins configuration: ${configPath}`)
  const previous = await configured(plugins, spec)
  if (previous === spec) return false

  const index = previous === undefined ? -1 : plugins.findIndex((entry) => targetOf(entry) === previous)
  const updated = applyEdits(
    text,
    index < 0
      ? modify(text, ["plugins"], [...plugins, spec], { formattingOptions: { tabSize: 2, insertSpaces: true } })
      : modify(text, typeof plugins[index] === "string" ? ["plugins", index] : ["plugins", index, "package"], spec, {}),
  )
  await mkdir(path.dirname(configPath), { recursive: true })
  const temporary = configPath + ".tmp"
  await writeFile(temporary, updated.endsWith("\n") ? updated : updated + "\n", { mode: 0o600 })
  await rename(temporary, configPath)
  return true
}

function targetOf(entry: unknown) {
  if (typeof entry === "string") return entry
  if (typeof entry === "object" && entry !== null && "package" in entry && typeof entry.package === "string")
    return entry.package
}

async function configured(plugins: readonly unknown[] | undefined, spec: string) {
  if (!plugins?.length) return
  const targets = plugins.map(targetOf)
  if (targets.includes(spec)) return spec
  if (!(await Npm.isRegistryPackage(spec))) return
  const name = await Npm.installs(spec)
  if (!name) return
  // A named Git spec can also start with "name@". Never replace it with a registry package.
  for (const target of targets) {
    if (target === name || (target?.startsWith(name + "@") && (await Npm.isRegistryPackage(target)))) return target
  }
}
