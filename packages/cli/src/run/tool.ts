import type { SessionMessageAssistantTool } from "@opencode/client/promise"
import { isRecord } from "@opencode/util/record"
import path from "node:path"
import { canonicalName, toolOutputText } from "../util/tool-output"

type Inline = {
  icon: string
  title: string
  description?: string
  mode?: "block"
  body?: string
}

export function toolInlineInfo(part: SessionMessageAssistantTool, directory: string): Inline {
  const name = canonicalName(part.name)
  const state = part.state
  const input: Record<string, unknown> = state.status === "streaming" ? {} : state.input
  const meta: Record<string, unknown> = state.status === "streaming" ? {} : (state.metadata ?? {})
  const output = state.status === "completed" ? toolOutputText(name, state.content) : undefined
  const file = () => displayPath(text(input.path) || text(input.filePath), directory)
  switch (name) {
    case "shell":
      return { icon: "$", title: text(input.command), mode: "block", body: output?.trim() }
    case "read": {
      const fields = Object.entries(input).flatMap(([key, value]) =>
        key !== "path" && key !== "filePath" && ["string", "boolean", "number"].includes(typeof value)
          ? [`${key}=${value}`]
          : [],
      )
      return { icon: "→", title: `Read ${file()}`, description: fields.length ? `[${fields.join(", ")}]` : undefined }
    }
    case "write":
      return { icon: "←", title: `Write ${file()}`, mode: "block", body: output }
    case "edit": {
      const first = Array.isArray(meta.files) ? meta.files[0] : undefined
      return {
        icon: "←",
        title: `Edit ${file()}`,
        mode: "block",
        body: text(isRecord(first) && first.patch) || text(meta.diff),
      }
    }
    case "patch": {
      const count = Array.isArray(meta.files) ? meta.files.length : 0
      return { icon: "%", title: count ? `Patch ${count} file${count === 1 ? "" : "s"}` : "Patch" }
    }
    case "list":
      return { icon: "→", title: file() ? `List ${file()}` : "List" }
    case "glob":
    case "grep": {
      const count = name === "glob" ? meta.count : meta.matches
      const description = [
        input.path ? `in ${file()}` : "",
        typeof count === "number" ? `${count} match${count === 1 ? "" : "es"}` : "",
      ]
        .filter(Boolean)
        .join(" · ")
      return { icon: "✱", title: `${name === "glob" ? "Glob" : "Grep"} "${text(input.pattern)}"`, description }
    }
    case "lsp": {
      const position =
        typeof input.line === "number" && typeof input.character === "number" ? `:${input.line}:${input.character}` : ""
      return { icon: "→", title: `LSP ${text(input.operation) || "request"}${file() ? " " + file() + position : ""}` }
    }
    case "subagent": {
      const kind = (text(input.agent) || text(input.subagent_type) || "unknown").replace(/\b\w/g, (c) =>
        c.toUpperCase(),
      )
      const title = text(input.description)
      return {
        icon: state.status === "error" ? "✗" : state.status === "running" ? "•" : "✓",
        title: title || `${kind} Subagent`,
        description: title ? `${kind} Agent` : undefined,
      }
    }
    case "skill":
      return { icon: "→", title: `Skill "${text(meta.name) || text(input.id)}"` }
    case "webfetch":
      return { icon: "%", title: input.url ? `WebFetch ${input.url}` : "WebFetch" }
    case "websearch": {
      const provider = text(meta.provider)
      const via = provider === "opencode" ? "OpenCode" : provider.replace(/^./, (c) => c.toUpperCase())
      const title = via ? `Web Search via ${via}` : "Web Search"
      return { icon: "◈", title: input.query ? `${title} "${input.query}"` : title }
    }
    case "question": {
      const count = Array.isArray(input.questions) ? input.questions.length : 0
      return { icon: "→", title: `Asked ${count} question${count === 1 ? "" : "s"}` }
    }
    case "todowrite": {
      const todos = Array.isArray(input.todos) ? input.todos : []
      const body = todos
        .flatMap((item) => {
          if (!isRecord(item) || !text(item.content)) return []
          const mark =
            item.status === "completed"
              ? "✓"
              : item.status === "in_progress"
                ? "•"
                : item.status === "cancelled"
                  ? "-"
                  : " "
          return [`[${mark}] ${item.content}`]
        })
        .join("\n")
      return { icon: "#", title: "Todos", mode: "block", body }
    }
    case "batch": {
      const count = Array.isArray(input.tool_calls) ? input.tool_calls.length : 0
      return {
        icon: "#",
        title: count ? `Batch ${count} tool${count === 1 ? "" : "s"}` : "Batch",
        mode: "block",
        body: output,
      }
    }
    case "invalid":
      return { icon: "✗", title: "Invalid Tool", mode: "block", body: output }
    default:
      return { icon: "⚙", title: `${part.name} ${Object.keys(input).length ? JSON.stringify(input) : "Unknown"}` }
  }
}

function text(value: unknown) {
  return typeof value === "string" ? value : ""
}

function displayPath(input: string, directory: string) {
  if (!input) return ""
  const windows = (value: string) => /^[A-Za-z]:[\\/]/.test(value) || value.startsWith("\\\\")
  const paths = windows(directory) ? path.win32 : path.posix
  if (paths === path.posix && windows(input)) return input.replaceAll("\\", "/")
  const absolute = paths.resolve(directory, input)
  const relative = paths.relative(directory, absolute) || "."
  const outside = relative === ".." || relative.startsWith(".." + paths.sep) || paths.isAbsolute(relative)
  return (outside ? absolute : relative).replaceAll("\\", "/")
}
