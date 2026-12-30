import { describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { brotliDecompressSync } from "node:zlib"
import { buildAppArchive } from "../script/app-assets"
import { AppArchive } from "../src/app-archive"

describe("app archive", () => {
  test("reads back every asset's bytes by key", () => {
    const entries = [
      ["index.html", new TextEncoder().encode("<html></html>")],
      ["_assets/empty.js", new Uint8Array()],
      ["_assets/engine.wasm", Uint8Array.from({ length: 70_000 }, (_, index) => index % 251)],
    ] as const

    const assets = AppArchive.decode(AppArchive.encode(entries))

    expect(Object.keys(assets)).toEqual(entries.map((entry) => entry[0]))
    entries.forEach(([key, body]) => expect(assets[key]).toEqual(body))
  })

  test("reads an archive that starts partway into its buffer", () => {
    const archive = AppArchive.encode([["sw.js", new Uint8Array([1, 2, 3])]])
    const shared = new Uint8Array(archive.length + 7)
    shared.set(archive, 7)

    expect(AppArchive.decode(shared.subarray(7))["sw.js"]).toEqual(new Uint8Array([1, 2, 3]))
  })

  test("reads an empty archive as no assets", () => {
    expect(AppArchive.decode(AppArchive.encode([]))).toEqual({})
  })

  test("buildAppArchive requires the web entry script and skips .br/.map sidecars", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "opencode-web-"))
    const previous = process.env.OPENCODE_WEB_DIR
    try {
      process.env.OPENCODE_WEB_DIR = path.join(dir, "missing")
      expect(AppArchive.decode(await buildAppArchive("beta", "0.0.0-test", { skipBuild: true }))).toEqual({})
      await expect(buildAppArchive("beta", "0.0.0-test")).rejects.toThrow("Web bundle not found")

      process.env.OPENCODE_WEB_DIR = dir
      const html = '<html><script type="module" crossorigin src="/assets/index-Xa37.js"></script></html>'
      await writeFile(path.join(dir, "index.html"), html)
      await mkdir(path.join(dir, "assets"))
      await writeFile(path.join(dir, "assets", "chunk.js"), "export const version = 1")
      await expect(buildAppArchive("beta", "0.0.0-test")).rejects.toThrow("incomplete")

      await writeFile(path.join(dir, "assets", "index-Xa37.js"), "import './chunk.js'")
      await writeFile(path.join(dir, "assets", "index-Xa37.js.br"), new Uint8Array([1, 2, 3]))
      await writeFile(path.join(dir, "assets", "index-Xa37.js.map"), "{}")
      await writeFile(path.join(dir, "assets", "InterVariable.woff2"), new Uint8Array([7, 8, 9]))

      const archive = AppArchive.decode(await buildAppArchive("beta", "0.0.0-test"))
      expect(Object.keys(archive)).toEqual([
        "assets/InterVariable.woff2",
        "assets/chunk.js",
        "assets/index-Xa37.js",
        "index.html",
      ])
      expect(brotliDecompressSync(archive["index.html"]!).toString()).toBe(html)
      expect(brotliDecompressSync(archive["assets/index-Xa37.js"]!).toString()).toBe("import './chunk.js'")
      expect(new Uint8Array(brotliDecompressSync(archive["assets/InterVariable.woff2"]!))).toEqual(
        new Uint8Array([7, 8, 9]),
      )
    } finally {
      if (previous === undefined) delete process.env.OPENCODE_WEB_DIR
      else process.env.OPENCODE_WEB_DIR = previous
      await rm(dir, { recursive: true, force: true })
    }
  })
})
