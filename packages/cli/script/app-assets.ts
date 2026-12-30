import { existsSync } from "node:fs"
import path from "node:path"
import { promisify } from "node:util"
import { brotliCompress, constants } from "node:zlib"
import { AppArchive } from "../src/app-archive"
import { collectFiles } from "./files"

const DEFAULT_WEB_DIR = path.resolve(import.meta.dirname, "../../web/dist")

export async function buildAppArchive(channel: string, _version: string, options?: { skipBuild?: boolean }) {
  if (options?.skipBuild) return AppArchive.encode([])
  const explicit = process.env.OPENCODE_WEB_DIR?.trim()
  const root = explicit ? path.resolve(explicit) : DEFAULT_WEB_DIR
  const index = Bun.file(path.join(root, "index.html"))
  if (!(await index.exists())) {
    throw new Error(
      `Web bundle not found at ${root}. Run bun run --cwd packages/web build, set OPENCODE_WEB_DIR, or pass --skip-web-ui for a headless build.`,
    )
  }
  // Vite changes the entry filename on every content change. A stale chunk alone is not a usable build.
  const entry = (await index.text()).match(/<script\b[^>]*\bsrc=["']\/?([^"'?#]+\.js)(?:\?[^"'#]*)?["']/i)?.[1]
  if (!entry || !existsSync(path.join(root, entry))) {
    throw new Error(
      `Web bundle at ${root} is incomplete (missing ${entry ?? "entry script"}). Run bun run --cwd packages/web build.`,
    )
  }
  return AppArchive.encode(
    await Promise.all(
      (await collectFiles(root))
        .map((key) => key.replaceAll(path.sep, "/"))
        // Skip precompressed sidecars and source maps.
        .filter((key) => !key.endsWith(".br") && !key.endsWith(".map") && key !== "SHA256SUMS")
        .toSorted()
        .map(async (key) => {
          const body = Buffer.from(await Bun.file(path.join(root, key)).arrayBuffer())
          // Independent entries let the server materialize only assets the browser requests.
          return [key, await compress(body, channel)] as const
        }),
    ),
  )
}

// Production releases (channel === "latest") use brotli quality 11 for the smallest transfer size.
// Non-production channels (dev, beta, pr) use quality 6, cutting compression time from ~1-2 min to a few seconds.
function compress(body: Buffer, channel: string) {
  return promisify(brotliCompress)(body, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: channel === "latest" ? 11 : 6,
      [constants.BROTLI_PARAM_SIZE_HINT]: body.length,
    },
  })
}
