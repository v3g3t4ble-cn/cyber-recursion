import { isRecord } from "@opencode/util/record"
import { Option, Schema } from "effect"

const aliases = new Map([
  ["bash", "shell"],
  ["task", "subagent"],
  ["apply_patch", "patch"],
])

export function canonicalName(toolName: string) {
  const name = toolName.toLocaleLowerCase()
  return aliases.get(name) ?? name
}

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))

/** The read tool returns text pages or directory entries in a JSON envelope. */
export function readDisplayText(text: string): string | undefined {
  if (!text.startsWith("{")) return
  const envelope = Option.getOrUndefined(decode(text))
  if (!isRecord(envelope)) return
  if (typeof envelope.content === "string" && (envelope.type === "text-page" || envelope.encoding === "utf8"))
    return envelope.content
  if (!Array.isArray(envelope.entries)) return
  return envelope.entries
    .flatMap((entry) => {
      if (typeof entry === "string") return [entry]
      return isRecord(entry) && typeof entry.path === "string" ? [entry.path] : []
    })
    .join("\n")
}

export function toolOutputText(name: string, content: ReadonlyArray<{ type: string; text?: string }> | undefined) {
  if (!content) return ""
  // Shell appends a status report for the model after the command output.
  if (canonicalName(name) === "shell") return content.find((item) => item.type === "text")?.text ?? ""
  const joined = content.flatMap((item) => (item.type === "text" && item.text ? [item.text] : [])).join("\n")
  return canonicalName(name) === "read" ? (readDisplayText(joined) ?? joined) : joined
}
