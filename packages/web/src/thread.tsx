import { Actions, Think } from "@ant-design/x"
import { XMarkdown } from "@ant-design/x-markdown"
import "@ant-design/x-markdown/themes/light.css"
import "@ant-design/x-markdown/themes/dark.css"
import type {
  OpenCodeClient,
  SessionMessageAssistant,
  SessionMessageAssistantTool,
  SessionMessageInfo,
} from "@opencode/client"
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query"
import { App, Button, Spin } from "antd"
import {
  ArrowDown,
  Bot,
  ChevronRight,
  CircleCheck,
  CircleStop,
  CircleX,
  ClipboardList,
  FileText,
  Layers,
  LoaderCircle,
  type LucideIcon,
  Paperclip,
  Repeat2,
  Settings2,
  Terminal,
  Wrench,
} from "lucide-react"
import { memo, type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { type Stream } from "./events"
import { Requests } from "./requests"
import { agentName } from "./tasks"
import "./trace.css"

type Props = {
  api: OpenCodeClient
  sessionID: string
  stream?: Stream
  running: boolean
  dark: boolean
}

const limit = 60
const timestamp = new Intl.DateTimeFormat("zh-CN", { timeStyle: "medium", hour12: false })

export default function Thread(props: Props) {
  const sessionID = props.sessionID
  const cache = useQueryClient()
  const app = App.useApp()
  const history = useInfiniteQuery({
    queryKey: ["messages", sessionID],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      props.api.message.list(
        pageParam ? { sessionID, cursor: pageParam, limit } : { sessionID, order: "desc", limit },
        { signal },
      ),
    getNextPageParam: (page) => (page.data.length === limit ? (page.cursor.next ?? undefined) : undefined),
  })
  const inbox = useQuery({
    queryKey: ["inbox", sessionID],
    queryFn: ({ signal }) => props.api.session.inbox.list({ sessionID }, { signal }),
  })
  const records = history.data?.pages.flatMap((page) => page.data).reverse() ?? []
  const viewport = useRef<HTMLDivElement>(null)
  const anchor = useRef<{ element: Element; top: number } | null>(null)
  const [following, setFollowing] = useState(true)

  function latest() {
    const panel = viewport.current
    if (panel) panel.scrollTop = panel.scrollHeight
    setFollowing(true)
  }

  function earlier() {
    const first = viewport.current?.querySelector("li")
    if (first) anchor.current = { element: first, top: first.getBoundingClientRect().top }
    void history.fetchNextPage()
  }

  useLayoutEffect(() => {
    setFollowing(true)
    anchor.current = null
  }, [sessionID])
  useLayoutEffect(() => {
    const panel = viewport.current
    if (!panel || history.isFetchingNextPage) return
    // Keep the same record in view when prepending a page. New deltas follow the tail only if the reader was there.
    if (anchor.current) {
      const previous = anchor.current
      anchor.current = null
      if (previous.element.isConnected) panel.scrollTop += previous.element.getBoundingClientRect().top - previous.top
      return
    }
    if (following) panel.scrollTop = panel.scrollHeight
  }, [following, history.data, history.isFetchingNextPage, props.stream, props.running])

  return (
    <>
      <div className="task-trace">
        <div
          ref={viewport}
          className="trace-scroll"
          role="region"
          aria-label="执行日志"
          tabIndex={0}
          onScroll={(event) => {
            const panel = event.currentTarget
            setFollowing(panel.scrollHeight - panel.scrollTop - panel.clientHeight < 36)
          }}
        >
          {history.isLoading && (
            <div className="trace-empty">
              <Spin />
            </div>
          )}
          {history.isError && (
            <Button block type="text" onClick={() => (history.isFetchNextPageError ? earlier() : history.refetch())}>
              无法加载执行记录，点击重试
            </Button>
          )}
          {history.hasNextPage && !history.isFetchNextPageError && (
            <Button type="text" block loading={history.isFetchingNextPage} onClick={earlier}>
              加载更早的记录
            </Button>
          )}
          {!records.length && history.isSuccess && !props.running && (
            <div className="trace-empty">
              <ClipboardList size={26} />
              暂无执行记录
            </div>
          )}
          <ol className="trace-log">
            {records.map((message) => (
              <RecordItem
                key={message.id}
                message={message}
                dark={props.dark}
                running={props.running}
                stream={message.id === props.stream?.messageID ? props.stream : undefined}
              />
            ))}
            {props.running && (
              <li className="trace-live" role="status">
                <span className="trace-marker">
                  <LoaderCircle size={16} className="spin" />
                </span>
                正在执行…
              </li>
            )}
          </ol>
        </div>
        {!following && (
          <button type="button" className="trace-jump" onClick={latest}>
            <ArrowDown size={14} />
            最新记录
          </button>
        )}
      </div>
      <div className="trace-pending">
        <Requests api={props.api} sessionID={sessionID} />
        {inbox.data?.map(
          (item) =>
            item.type === "user" && (
              <div className="queued" key={item.id}>
                <span>待处理 · {item.payload.text || "附件"}</span>
                <Button
                  size="small"
                  type="text"
                  onClick={() =>
                    props.api.session.inbox
                      .cancel({ sessionID, inboxID: item.id })
                      .then(() => cache.invalidateQueries({ queryKey: ["inbox", sessionID] }))
                      .catch((error) => app.message.error(error.message))
                  }
                >
                  撤回
                </Button>
              </div>
            ),
        )}
      </div>
    </>
  )
}

function Entry(props: {
  icon: LucideIcon
  title: string
  time: number
  detail?: string
  tone?: "accent" | "success" | "failure"
  copy?: string
  children?: ReactNode
}) {
  const date = new Date(props.time)
  return (
    <li data-tone={props.tone}>
      <span className="trace-marker">
        <props.icon size={15} />
      </span>
      <div className="trace-title">
        <strong>{props.title}</strong>
        {props.detail && <span title={props.detail}>{props.detail}</span>}
        {props.copy && <Actions.Copy text={props.copy} />}
        <time dateTime={date.toISOString()} title={date.toLocaleString("zh-CN")}>
          {timestamp.format(date)}
        </time>
      </div>
      {props.children && <div className="trace-body">{props.children}</div>}
    </li>
  )
}

const RecordItem = memo(function RecordItem(
  props: Pick<Props, "stream" | "dark" | "running"> & { message: SessionMessageInfo },
) {
  const item = props.message
  const time = item.time.created
  switch (item.type) {
    case "user":
      return (
        <Entry time={time} icon={ClipboardList} title={item.metadata?.source === "goal" ? "启动持续目标" : "任务指令"}>
          {item.metadata?.source === "goal" ? (
            <details>
              <summary>查看目标指令</summary>
              <div className="trace-text">{item.text}</div>
            </details>
          ) : (
            <div className="trace-text">{item.text}</div>
          )}
          {item.files?.map((file, index) => (
            <div className="file" key={index}>
              <Paperclip size={14} />
              {file.name || file.mime}
            </div>
          ))}
        </Entry>
      )
    case "idle":
      if (item.outcome === "failed")
        return (
          <Entry time={time} icon={CircleX} title="执行失败" tone="failure">
            {item.error && <div role="alert">{item.error.message}</div>}
          </Entry>
        )
      if (item.outcome === "interrupted") return <Entry time={time} icon={CircleStop} title="已停止执行" />
      return <Entry time={time} icon={CircleCheck} title="本次执行结束" tone="success" />
    case "model-switched":
      return <Entry time={time} icon={Layers} title="选择模型" detail={item.model.id} />
    case "agent-switched":
      return <Entry time={time} icon={Bot} title="指定 Agent" detail={agentName(item.agent)} />
    case "location-switched":
      return <Entry time={time} icon={Settings2} title="切换目录" detail={item.location.directory} />
    case "shell":
      return (
        <Entry
          time={time}
          icon={Terminal}
          title="运行命令"
          detail={
            {
              running: "执行中",
              timeout: "超时",
              killed: "已终止",
              exited: item.exit === undefined ? "已退出" : "退出码 " + item.exit,
            }[item.status]
          }
        >
          <details>
            <summary>{item.command}</summary>
            <pre>{item.output?.output}</pre>
          </details>
        </Entry>
      )
    case "skill":
      return <Entry time={time} icon={Settings2} title="启用技能" detail={item.name} />
    case "system":
    case "synthetic":
      if (item.metadata?.source === "goal")
        return (
          <Entry
            time={time}
            icon={Repeat2}
            title={item.metadata.reminder ? "恢复目标上下文" : item.description ? "启动持续目标" : "继续推进目标"}
          >
            <details>
              <summary>查看目标指令</summary>
              <div className="trace-text">{item.text}</div>
            </details>
          </Entry>
        )
      if (item.metadata?.source === "automation")
        return (
          <Entry time={time} icon={Repeat2} title="定时指令">
            <div className="trace-text">{item.text}</div>
          </Entry>
        )
      return (
        <Entry time={time} icon={FileText} title="系统记录">
          <div className="trace-text">{item.description || item.text}</div>
        </Entry>
      )
    case "compaction":
      return (
        <Entry
          time={time}
          icon={Layers}
          title="压缩上下文"
          detail={{ running: "执行中", completed: "已完成", failed: "失败" }[item.status]}
        >
          {item.status === "failed" ? (
            <div role="alert">{item.error.message}</div>
          ) : (
            item.summary && (
              <details>
                <summary>摘要</summary>
                <div className="trace-text">{item.summary}</div>
              </details>
            )
          )}
        </Entry>
      )
    case "assistant":
      return <Step message={item} stream={props.stream} running={props.running} dark={props.dark} />
  }
})

function Step(props: Pick<Props, "stream" | "dark" | "running"> & { message: SessionMessageAssistant }) {
  const item = props.message
  const streaming = props.running && !item.time.completed
  const parts = item.content.slice()
  if (props.stream && !item.time.completed) {
    for (const [index, part] of Object.entries(props.stream.parts)) {
      const stored = parts[+index]
      if (!stored || (stored.type !== "tool" && !stored.text)) parts[+index] = part
    }
  }
  const text = !streaming ? parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n") : undefined
  const error = item.error?.type === "aborted" ? undefined : item.error
  if (!parts.length && !error && !item.retry) return null
  return (
    <Entry
      time={item.time.created}
      icon={Bot}
      title={agentName(item.agent)}
      tone="accent"
      detail={item.model.id}
      copy={text}
    >
      <div className="answer">
        {parts.map((part, index) => {
          if (part.type === "tool") return <Tool key={part.id} part={part} />
          if (part.type === "reasoning")
            return (
              <Think key={index} title="推理过程" defaultExpanded={false} loading={streaming && !part.time?.completed}>
                {part.text}
              </Think>
            )
          return (
            <XMarkdown
              key={index}
              className={props.dark ? "x-markdown-dark" : "x-markdown-light"}
              content={part.text}
              streaming={{ hasNextChunk: streaming }}
              escapeRawHtml
              openLinksInNewTab
            />
          )
        })}
        {!!item.snapshot?.files?.length && (
          <details>
            <summary>涉及文件 · {item.snapshot.files.length}</summary>
            <pre>{item.snapshot.files.join("\n")}</pre>
          </details>
        )}
        {item.retry && (
          <div>
            第 {item.retry.attempt} 次重试 · {item.retry.error.message}
          </div>
        )}
        {error && <div role="alert">{error.message}</div>}
      </div>
    </Entry>
  )
}

function Tool(props: { part: SessionMessageAssistantTool }) {
  const [open, setOpen] = useState(false)
  const part = props.part
  const state = part.state
  const status = { running: "执行中", streaming: "接收参数", completed: "完成", error: "失败" }[state.status]
  const duration = part.time.completed && part.time.completed - (part.time.ran ?? part.time.created)
  return (
    <details className="trace-tool" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <ChevronRight size={14} />
        <Wrench size={14} />
        <code>{part.name}</code>
        {duration !== undefined && (
          <small>{duration < 1000 ? duration + " ms" : (duration / 1000).toFixed(1) + " s"}</small>
        )}
        <span data-status={state.status}>{status}</span>
      </summary>
      {open && (
        <>
          <small>输入</small>
          <pre>{typeof state.input === "string" ? state.input : JSON.stringify(state.input, null, 2)}</pre>
          {state.status === "error" && <div role="alert">{state.error.message}</div>}
          {"content" in state && state.content && (
            <>
              <small>输出</small>
              {state.content.map((item, i) => (
                <pre key={i}>{item.type === "text" ? item.text : (item.name ?? item.mime)}</pre>
              ))}
            </>
          )}
        </>
      )}
    </details>
  )
}
