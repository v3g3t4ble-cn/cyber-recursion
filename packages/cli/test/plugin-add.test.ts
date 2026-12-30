import { expect, test } from "bun:test"
import path from "node:path"
import { writePluginConfig } from "../src/commands/handlers/plugin/add"
import { tmpdir } from "./fixture/tmpdir"

const name = "@fixture/plugin"

test("adding a new version replaces the configured package in place", async () => {
  await using root = await tmpdir()
  const file = path.join(root.path, "opencode.json")
  const other = ["@fixture/plugin-extra@1", "github:fixture/plugin#main"]
  await Bun.write(file, JSON.stringify({ plugins: [name + "@1.0.0", ...other] }))

  expect(await writePluginConfig(file, name + "@2.0.0")).toBe(true)
  expect(await Bun.file(file).json()).toEqual({ plugins: [name + "@2.0.0", ...other] })
  expect(await writePluginConfig(file, name + "@2.0.0")).toBe(false)
})

test("changing a plugin version preserves its options and JSONC comments", async () => {
  await using root = await tmpdir()
  const file = path.join(root.path, "opencode.jsonc")
  const text = '{ "plugins": [ /* configured */ { "package": "example@1", "options": { "enabled": false } } ] }'
  await Bun.write(file, text)

  expect(await writePluginConfig(file, "example@2")).toBe(true)
  expect(await Bun.file(file).text()).toBe(text.replace("example@1", "example@2") + "\n")
})
