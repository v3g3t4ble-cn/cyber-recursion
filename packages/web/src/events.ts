import type { OpenCodeClient, OpenCodeEvent } from "@opencode/client"
import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"

export type Stream = {
  sessionID: string
  messageID: string
  parts: Record<number, { type: "text" | "reasoning"; text: string }>
}

// Deltas are transient. Reconcile them with the persisted messages after each step and on reconnect.
export function useEvents(api: OpenCodeClient, sessionID: string) {
  const cache = useQueryClient()
  const [connected, setConnected] = useState(false)
  const [stream, setStream] = useState<Stream>()
  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    const refresh = (name: string) => cache.invalidateQueries({ queryKey: [name] })
    const pending = new Set<string>()
    let timer: number | undefined
    let retry: number | undefined
    function schedule(...names: string[]) {
      names.forEach((name) => pending.add(name))
      timer ??= window.setTimeout(() => {
        timer = undefined
        pending.forEach(refresh)
        pending.clear()
      }, 100)
    }
    function receive(event: OpenCodeEvent) {
      if (event.type === "server.connected") {
        setConnected(true)
        setStream(undefined)
        void cache.invalidateQueries()
        return
      }
      if (
        [
          "model.updated",
          "agent.updated",
          "command.updated",
          "provider.updated",
          "plugin.updated",
          "credential.updated",
          "credential.switched",
          "integration.updated",
          "config.updated",
        ].includes(event.type)
      ) {
        return schedule("catalog")
      }
      if (event.type === "rpc.opencode.goal.changed")
        return void cache.invalidateQueries({ queryKey: ["goal", event.data.sessionID] })
      if (event.type.startsWith("session.execution.") || event.type === "session.idle")
        schedule("active", "sessions", "jobs")
      if (
        ["session.created", "session.archived", "session.unarchived", "session.deleted", "session.moved"].includes(
          event.type,
        )
      )
        schedule("sessions", "projects")
      if (
        ["session.renamed", "session.metadata.updated", "session.model.selected", "session.agent.selected"].includes(
          event.type,
        )
      )
        schedule("sessions")
      if (event.type === "project.updated") return schedule("projects")
      if (event.type === "artifact.updated") return schedule("artifacts")
      if (event.type === "vcs.branch.updated") return schedule("branch")
      if (event.type === "filesystem.changed") return schedule("files")
      if (event.type === "experimental.job.updated") return schedule("jobs")
      if (event.type.startsWith("permission.") || event.type.startsWith("form.")) return schedule("pending", "requests")
      if (
        !sessionID ||
        !event.data ||
        typeof event.data !== "object" ||
        !("sessionID" in event.data) ||
        event.data.sessionID !== sessionID
      )
        return
      if (
        event.type === "session.text.delta" ||
        event.type === "session.reasoning.delta" ||
        event.type === "session.text.ended" ||
        event.type === "session.reasoning.ended"
      ) {
        const data = event.data
        const type = event.type.startsWith("session.text") ? "text" : "reasoning"
        setStream((previous) => {
          const parts = previous?.messageID === data.assistantMessageID ? previous.parts : {}
          const text = "text" in data ? data.text : (parts[data.ordinal]?.text ?? "") + data.delta
          return { sessionID, messageID: data.assistantMessageID, parts: { ...parts, [data.ordinal]: { type, text } } }
        })
        return
      }
      if (event.type.startsWith("session.inbox.")) schedule("inbox")
      if (event.type === "session.idle") schedule("changes")
      if (
        event.type.startsWith("session.") &&
        !event.type.endsWith(".delta") &&
        event.type !== "session.tool.progress"
      ) {
        schedule("messages", "session")
      }
    }
    async function listen() {
      for await (const event of api.event.subscribe({ signal })) receive(event)
    }
    function start() {
      listen()
        .catch(() => undefined)
        .then(() => {
          if (signal.aborted) return
          setConnected(false)
          retry = window.setTimeout(start, 2500)
        })
    }
    start()
    return () => {
      controller.abort()
      window.clearTimeout(retry)
      window.clearTimeout(timer)
    }
  }, [api, cache, sessionID])
  return { connected, stream: stream?.sessionID === sessionID ? stream : undefined }
}
