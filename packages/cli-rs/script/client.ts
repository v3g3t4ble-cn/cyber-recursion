import { mkdir, mkdtemp } from "node:fs/promises"
import path from "node:path"

export function command(args: string[]) {
  return ["bun", "--no-install", path.resolve(import.meta.dir, "../../cli/src/index.ts"), ...args]
}

export type Sandbox = { root: string; cwd: string; env: Record<string, string> }

export async function sandbox(env: Record<string, string> = {}): Promise<Sandbox> {
  const parent = process.env.TMPDIR ?? "/tmp"
  await mkdir(parent, { recursive: true })
  const root = await mkdtemp(path.join(parent, "opencode-rs-sandbox-"))
  const dirs = {
    home: "home",
    config: "home/.config",
    data: "home/.local/share",
    state: "home/.local/state",
    cache: "home/.cache",
    tmp: "tmp",
    work: "work",
  }
  const paths = Object.fromEntries(Object.entries(dirs).map(([key, dir]) => [key, path.join(root, dir)])) as Record<
    keyof typeof dirs,
    string
  >
  await Promise.all(Object.values(paths).map((dir) => mkdir(dir, { recursive: true })))
  return {
    root,
    cwd: paths.work,
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      LANG: "C.UTF-8",
      HOME: paths.home,
      // The TS home for discovery and the global skill folders (`@opencode/util/global`).
      OPENCODE_TEST_HOME: paths.home,
      XDG_CONFIG_HOME: paths.config,
      XDG_DATA_HOME: paths.data,
      XDG_STATE_HOME: paths.state,
      XDG_CACHE_HOME: paths.cache,
      TMPDIR: paths.tmp,
      OPENCODE_CLI_NAME: "opencode",
      OPENCODE_DISABLE_AUTOUPDATE: "1",
      ...env,
    },
  }
}
