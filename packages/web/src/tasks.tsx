import type { AgentInfo, SessionInfo } from "@opencode/client"
import type { Goal } from "@opencode/schema/goal"
import { Dropdown, Input, Segmented } from "antd"
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  Bot,
  Boxes,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CirclePause,
  CircleX,
  ClipboardCheck,
  Columns3,
  Compass,
  Ellipsis,
  FolderKanban,
  Inbox,
  List,
  ListChecks,
  LoaderCircle,
  Pencil,
  Play,
  Search,
  Trash2,
  Workflow,
  Wrench,
} from "lucide-react"
import { useState } from "react"

const states = {
  running: { label: "执行中", icon: LoaderCircle },
  pending: { label: "待确认", icon: Inbox },
  paused: { label: "目标暂停", icon: CirclePause },
  unknown: { label: "待核对", icon: CircleDashed },
  review: { label: "待验收", icon: ClipboardCheck },
  succeeded: { label: "已完成", icon: CircleCheck },
  interrupted: { label: "已停止", icon: CirclePause },
  failed: { label: "失败", icon: CircleX },
  idle: { label: "未执行", icon: CircleDashed },
}

export type State = keyof typeof states
export function needsAction(state: State) {
  return state === "pending" || state === "review" || state === "paused" || state === "unknown"
}
export type Task = { row: SessionInfo; state: State }
export type Edit = (task: SessionInfo, action: string) => void

export function brief(row: SessionInfo) {
  const data = row.metadata?.task
  if (!data || typeof data !== "object" || Array.isArray(data)) return
  return {
    objective: typeof data.objective === "string" ? data.objective : "",
    acceptance: typeof data.acceptance === "string" ? data.acceptance : "",
    continuous: data.continuous === true,
  }
}

export function status(row: SessionInfo, running: boolean, pending: boolean, goal?: Goal.State | null): State {
  if (pending) return "pending"
  if (running || goal?.status === "active") return "running"
  if (goal?.status === "paused") return "paused"
  const task = brief(row)
  if (task?.continuous && !goal) return "unknown"
  if (row.outcome === "succeeded" && task?.acceptance && row.metadata?.acceptedRun !== row.time.idle) return "review"
  return row.outcome ?? "idle"
}

export function Badge({ state }: { state: State }) {
  const Icon = states[state].icon
  return (
    <span className={"task-badge " + state}>
      <Icon size={14} className={state === "running" ? "spin" : undefined} />
      {states[state].label}
    </span>
  )
}

export function time(value: number) {
  return new Date(value).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
}

export function TaskMenu({ row, edit }: { row: SessionInfo; edit: Edit }) {
  return (
    <Dropdown
      trigger={["click"]}
      menu={{
        items: [
          { key: "rename", label: "重命名", icon: <Pencil size={14} /> },
          {
            key: "archive",
            label: row.time.archived ? "取消归档" : "归档",
            icon: row.time.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />,
          },
          { key: "delete", danger: true, label: "删除任务", icon: <Trash2 size={14} /> },
        ],
        onClick: ({ key }) => edit(row, key),
      }}
    >
      <button className="icon" aria-label="任务操作">
        <Ellipsis />
      </button>
    </Dropdown>
  )
}

const groups = [
  { key: "all", icon: FolderKanban, title: "全部任务", test: (_: State) => true },
  { key: "running", icon: Workflow, title: "执行中", test: (s: State) => s === "running" },
  { key: "pending", icon: Inbox, title: "待我处理", test: needsAction },
  { key: "succeeded", icon: CircleCheck, title: "已完成", test: (s: State) => s === "succeeded" },
  {
    key: "other",
    icon: CirclePause,
    title: "其他",
    test: (s: State) => s === "failed" || s === "idle" || s === "interrupted",
  },
]
export function agentName(id?: string, name?: string) {
  if (id === "build") return "工程 Agent"
  if (id === "plan") return "规划（只读）"
  return name ?? id ?? "项目默认"
}

type Shared = { tasks: Task[]; agents: AgentInfo[]; open: (id: string) => void; create: () => void }
type TaskListProps = Shared & {
  edit: Edit
  view: "overview" | "archive" | "inbox"
  team: () => void
  configure: () => void
  connections: number
  models: number
}
export function TaskList(props: TaskListProps) {
  const overview = props.view === "overview"
  const [selected, setSelected] = useState("all")
  const [search, setSearch] = useState("")
  const [layout, setLayout] = useState(() => (localStorage.getItem("cyber:layout") === "board" ? "board" : "list"))
  const match = search.trim().toLowerCase()
  const agents = new Map(props.agents.map((agent) => [agent.id, agent.name]))
  function assignee(row: SessionInfo) {
    return agentName(row.agent, row.agent ? agents.get(row.agent) : undefined)
  }
  const tasks = props.tasks.filter((item) =>
    [item.row.title, assignee(item.row), item.row.model?.id, states[item.state].label].some((value) =>
      value?.toLowerCase().includes(match),
    ),
  )
  const group = groups.find((item) => item.key === selected) ?? groups[0]
  const filtered = tasks.filter((task) => group.test(task.state))
  const board = layout === "board" && overview
  function entry({ row, state }: Task) {
    return (
      <div className="task-row" key={row.id}>
        <button className="entry-open" onClick={() => props.open(row.id)}>
          <span className="task-name">
            <b>{row.title || "未命名任务"}</b>
            <small>
              {row.parentID ? "子任务 · " : brief(row)?.continuous ? "持续推进 · " : ""}
              {row.model?.id || "未选择模型"}
            </small>
          </span>
          <Badge state={state} />
          <span className="entry-agent">{assignee(row)}</span>
          <time title={new Date(row.time.updated).toLocaleString()}>{time(row.time.updated)}</time>
        </button>
        <TaskMenu row={row} edit={props.edit} />
      </div>
    )
  }
  return (
    <>
      {overview && (
        <div className="task-metrics">
          {groups.slice(0, 4).map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.key}
                aria-pressed={selected === item.key}
                className={"metric " + item.key}
                onClick={() => setSelected(selected === item.key ? "all" : item.key)}
              >
                <span className="metric-icon">
                  <Icon size={20} />
                </span>
                <span>
                  {item.title}
                  <strong>{props.tasks.filter((task) => item.test(task.state)).length}</strong>
                </span>
              </button>
            )
          })}
        </div>
      )}
      <div className={overview && !board ? "overview-grid" : ""}>
        <section className="task-panel">
          <div className="panel-heading">
            <h2>
              {overview
                ? selected === "all"
                  ? "任务列表"
                  : group.title
                : props.view === "archive"
                  ? "归档记录"
                  : "待办任务"}
            </h2>
            <span className="spacer" />
            <Input
              prefix={<Search size={15} />}
              className="task-search"
              aria-label="搜索任务"
              placeholder="搜索任务"
              allowClear
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {overview && (
              <Segmented
                aria-label="视图"
                value={layout}
                onChange={(value) => {
                  setLayout(value)
                  localStorage.setItem("cyber:layout", value)
                  setSelected("all")
                }}
                options={[
                  { value: "list", icon: <List aria-label="列表视图" size={16} /> },
                  { value: "board", icon: <Columns3 aria-label="看板视图" size={16} /> },
                ]}
              />
            )}
          </div>
          {!filtered.length ? (
            <div className="desk-empty">
              <div className="empty-illustration">
                <ListChecks size={28} />
              </div>
              <b>
                {match
                  ? "未找到匹配任务"
                  : overview
                    ? selected === "all"
                      ? "创建第一个工程任务"
                      : "当前状态下没有任务"
                    : props.view === "archive"
                      ? "暂无已归档的任务"
                      : "所有待办已处理"}
              </b>
              {overview && selected === "all" && !match && (
                <>
                  <p>填写目标和验收标准，工程 Agent 会规划、执行并核对结果。</p>
                  <button onClick={() => props.create()}>
                    填写任务单 <ArrowUpRight size={15} />
                  </button>
                </>
              )}
              {(match || selected !== "all") && (
                <button
                  onClick={() => {
                    setSearch("")
                    setSelected("all")
                  }}
                >
                  清除筛选
                </button>
              )}
            </div>
          ) : board ? (
            <div className="task-board">
              {groups
                .slice(1)
                .filter((item) => selected === "all" || item.key === selected)
                .map((item) => {
                  const rows = filtered.filter((task) => item.test(task.state))
                  return (
                    <section key={item.key} className={"lane " + item.key}>
                      <b>
                        {item.key === "other" ? "未执行 / 已停止 / 失败" : item.title}
                        <span>{rows.length}</span>
                      </b>
                      {rows.map(entry)}
                    </section>
                  )
                })}
            </div>
          ) : (
            <div className="task-table">
              <div className="task-heading">
                <span>任务名称 / 模型</span>
                <span>状态</span>
                <span>执行 Agent</span>
                <span>最近更新</span>
              </div>
              {filtered.map(entry)}
            </div>
          )}
        </section>
        {overview && !board && (
          <div className="side-stack">
            <section className="task-panel">
              <div className="panel-heading">
                <h2>Agent 团队</h2>
                <span className="spacer" />
                <button className="go" onClick={props.team}>
                  查看全部 <ChevronRight size={14} />
                </button>
              </div>
              <div className="compact-team">
                {props.agents.slice(0, 5).map((agent) => (
                  <button className="team-member" key={agent.id} onClick={props.team}>
                    <AgentIcon id={agent.id} />
                    <strong>{agentName(agent.id, agent.name)}</strong>
                    <span className="spacer" />
                    <small>{agent.mode === "subagent" ? "子 Agent" : "主 Agent"}</small>
                  </button>
                ))}
                {!props.agents.length && <div className="hint">暂无可用 Agent</div>}
              </div>
            </section>
            <button className="task-panel api-summary" onClick={props.configure}>
              <Boxes size={20} />
              <span>
                <strong>模型连接</strong>
                <small>
                  {props.connections
                    ? props.connections + " 个 API 连接 · " + props.models + " 个模型"
                    : "配置 API 地址与密钥"}
                </small>
              </span>
              <span className="spacer" />
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </div>
    </>
  )
}

export function AgentIcon({ id }: { id: string }) {
  const Icon = id === "build" ? Wrench : id === "explore" ? Compass : Bot
  return (
    <span className={"agent-icon " + id}>
      <Icon size={17} />
    </span>
  )
}

export function Team(props: Shared) {
  return (
    <div className="agent-grid">
      {props.agents.map((agent) => {
        const assigned = props.tasks.filter((task) => task.row.agent === agent.id && task.state === "running")
        return (
          <section className="task-panel agent-panel" key={agent.id}>
            <div className="team-member">
              <AgentIcon id={agent.id} />
              <strong>{agentName(agent.id, agent.name)}</strong>
              <small>{agent.mode === "subagent" ? "子 Agent" : "主 Agent"}</small>
            </div>
            <p>
              {agent.id === "build"
                ? "根据目标规划步骤、协调子 Agent、执行任务并核对结果。只需要方案时，在任务要求中注明即可。"
                : agent.description ||
                  (agent.mode === "subagent" ? "由主 Agent 在执行任务时调用。" : "可直接分派项目任务。")}
            </p>
            {assigned.map((task) => (
              <button key={task.row.id} className="go" onClick={() => props.open(task.row.id)}>
                <LoaderCircle size={13} className="spin" />
                {task.row.title || "未命名任务"}
              </button>
            ))}
            {agent.mode !== "subagent" ? (
              <button className="dispatch" onClick={props.create}>
                <Play size={13} />
                分派任务
              </button>
            ) : (
              <span className="hint">由主 Agent 调用</span>
            )}
          </section>
        )
      })}
    </div>
  )
}
