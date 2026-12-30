#!/usr/bin/env bun

import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"

if (!process.argv[2]) throw new Error("Usage: catalog-smoke.ts <binary>")
const binary = path.resolve(process.argv[2])
const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "opencode-catalog-smoke-")))
// A legacy provider environment variable must not add models to a fresh workspace.
const result = Bun.spawnSync([binary, "models", "--standalone"], {
  cwd: root,
  env: {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("OPENCODE_"))),
    HOME: root,
    USERPROFILE: root,
    OPENCODE_TEST_HOME: root,
    OPENCODE_DB: path.join(root, "opencode.db"),
    OPENAI_API_KEY: "smoke",
    XDG_CACHE_HOME: path.join(root, "cache"),
    XDG_CONFIG_HOME: path.join(root, "config"),
    XDG_DATA_HOME: path.join(root, "data"),
    XDG_STATE_HOME: path.join(root, "state"),
  },
})
await fs.rm(root, { recursive: true, force: true })
if (result.exitCode !== 0) throw new Error(`${binary} models exited with ${result.exitCode}: ${result.stderr}`)
if (result.stdout.toString().trim()) throw new Error(`${binary} listed models without an API connection: ${result.stdout}`)
console.log(`${binary} has no models before adding an API connection`)
