#!/usr/bin/env bun
/**
 * Refreshes the models.dev fixture used by catalog tests and provider compatibility checks,
 * or writes it to the path given as the first argument.
 */
import path from "node:path"
import { committedSnapshot, fetchModelsSnapshot } from "./models-snapshot"

const target = process.argv[2] ? path.resolve(process.argv[2]) : Bun.fileURLToPath(committedSnapshot)
const snapshot = await fetchModelsSnapshot()
await Bun.write(target, snapshot.text)
console.log(`Wrote ${snapshot.providers} providers (${snapshot.text.length} bytes) to ${target}`)
