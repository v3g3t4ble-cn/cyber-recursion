import type { OpenCodeClient, SessionInfo } from "@opencode/client"
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query"
import { App, Button, Drawer, Grid, Input, Modal, Spin, Tooltip } from "antd"
import {
  Archive,
  Boxes,
  ChevronDown,
  ChevronRight,
  Clock3,
  FolderKanban,
  FolderOpen,
  FolderTree,
  GitBranch,
  Inbox,
  Layers3,
  LayoutDashboard,
  LogOut,
  Moon,
  PanelLeft,
  Plus,
  RefreshCw,
  Settings2,
  Sun,
  Users,
} from "lucide-react"
import { useEffect, useState } from "react"
import { Brand } from "./art"
import { Composer } from "./composer"
import { useEvents } from "./events"
import { TaskList, Team, brief, needsAction, status } from "./tasks"
import { TaskDetail } from "./task-detail"
import { Schedules } from "./schedules"
import { Files, Outputs } from "./outputs"
import { Projects } from "./projects"
import "./workbench.css"

const pages = {
  projects: { label: "项目中心", icon: FolderKanban },
  overview: { label: "任务总览", icon: LayoutDashboard },
  inbox: { label: "待我处理", icon: Inbox },
  schedules: { label: "自动化", icon: Clock3 },
  archive: { label: "已归档", icon: Archive },
  agents: { label: "Agent 团队", icon: Users },
  files: { label: "项目文件", icon: FolderTree },
  outputs: { label: "产物库", icon: Layers3 },
}
type Page = keyof typeof pages
type Props = {
  api: OpenCodeClient
  directory: string
  dark: boolean
  toggle: () => void
  disconnect: () => void
}

export default function Workspace(props: Props) {
  const api = props.api
  const cache = useQueryClient()
  const app = App.useApp()
  const mobile = !Grid.useBreakpoint().md
  const [collapsed, setCollapsed] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const storage = "workspace:" + props.directory
  const [directory, setDirectory] = useState(() => sessionStorage.getItem(storage) ?? props.directory)
  const [page, setPage] = useState<Page>(() => (sessionStorage.getItem(storage) ? "overview" : "projects"))
  const [sessionID, setSessionID] = useState("")
  const [dialog, setDialog] = useState<"settings" | "new" | SessionInfo>()
  const [configure, setConfigure] = useState(false)
  const [input, setInput] = useState("")
  const events = useEvents(api, sessionID)
  const location = { directory }
  const archive = page === "archive"
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: ({ signal }) => api.experimental.project.overview({ signal }),
  })
  const sessions = useQuery({
    queryKey: ["sessions", directory, archive],
    queryFn: async ({ signal }) => {
      const rows: SessionInfo[] = []
      const limit = 100
      let response = await api.session.list(
        { directory, archived: archive ? undefined : false, order: "desc", limit },
        { signal },
      )
      rows.push(...response.data)
      while (response.data.length === limit && response.cursor.next) {
        response = await api.session.list({ cursor: response.cursor.next, limit }, { signal })
        rows.push(...response.data)
      }
      return rows
    },
    refetchInterval: events.connected ? false : 8000,
  })
  const active = useQuery({
    queryKey: ["active"],
    queryFn: ({ signal }) => api.session.active({ signal }),
    refetchInterval: events.connected ? false : 5000,
  })
  const pending = useQuery({
    queryKey: ["pending", directory],
    queryFn: async ({ signal }) => {
      const [permissions, forms] = await Promise.all([
        api.permission.request.list({ location }, { signal }),
        api.form.list({ location }, { signal }),
      ])
      return [...permissions.data, ...forms.data].map((item) => item.sessionID)
    },
    refetchInterval: events.connected ? false : 5000,
  })
  const agents = useQuery({
    queryKey: ["catalog", directory, "agents"],
    queryFn: async ({ signal }) => (await api.agent.list({ location }, { signal })).data,
    select: (items) => {
      // The server puts the configured default first. Only it receives new top-level tasks.
      const primary = items.find((item) => !item.hidden && item.mode !== "subagent")
      const children = items.filter((item) => !item.hidden && item.mode === "subagent")
      return { primary, team: primary ? [primary, ...children] : children }
    },
  })
  const connections = useQuery({
    queryKey: ["catalog", "connections"],
    queryFn: ({ signal }) => api.experimental.credential.model.list({ signal }),
  })
  const models = useQuery({
    queryKey: ["catalog", directory, "models"],
    queryFn: async ({ signal }) => (await api.model.list({ location }, { signal })).data,
  })
  const vcs = useQuery({
    queryKey: ["branch", directory],
    queryFn: async ({ signal }) => (await api.vcs.get({ location }, { signal })).data,
  })
  const session = useQuery({
    queryKey: ["session", sessionID],
    enabled: !!sessionID,
    queryFn: ({ signal }) => api.session.get({ sessionID }, { signal }),
  })
  const selected = session.data
  const rows = sessions.data ?? []
  const monitored = rows.filter((row) => brief(row)?.continuous)
  if (selected && brief(selected)?.continuous && !monitored.some((row) => row.id === sessionID))
    monitored.push(selected)
  const goals = useQueries({
    queries: monitored.map((row) => ({
      queryKey: ["goal", row.id, row.location.directory],
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const { Goal } = await import("@opencode/schema/goal")
        return api
          .rpc(Goal.Definition)
          .get({ sessionID: row.id }, { location: { directory: row.location.directory }, signal })
      },
      refetchInterval: events.connected ? (false as const) : 8000,
      retry: 2,
    })),
  })
  const progress = new Map(monitored.map((row, index) => [row.id, goals[index].data]))
  const waiting = new Set(pending.data)
  const tasks = rows.map((row) => ({
    row,
    state: status(row, !!active.data?.[row.id], waiting.has(row.id), progress.get(row.id)),
  }))
  const roots = tasks.filter((task) => !task.row.parentID)
  const inbox = tasks.filter((task) => !task.row.time.archived && needsAction(task.state))
  const running = !!active.data?.[sessionID]
  const current = projects.data?.find((entry) => entry.project.canonical === directory)
  const project = current?.project.name || directory.split(/[\\/]/).filter(Boolean).at(-1) || directory

  function refresh() {
    void cache.invalidateQueries({ queryKey: ["sessions"] })
    void cache.invalidateQueries({ queryKey: ["session"] })
    void cache.invalidateQueries({ queryKey: ["pending"] })
  }
  function open(id: string) {
    setSessionID(id)
    setDialog(undefined)
    setDrawer(false)
    if (!id) refresh()
  }
  function navigate(next: Page) {
    if (next === "projects") void projects.refetch()
    setPage(next)
    open("")
  }
  function create() {
    setDrawer(false)
    setDialog("new")
  }
  function configureModels() {
    setDrawer(false)
    setDialog(undefined)
    setConfigure(true)
  }
  function enter(directory: string) {
    sessionStorage.setItem(storage, directory)
    setDirectory(directory)
    void projects.refetch()
    navigate("overview")
  }
  const change = useMutation({
    mutationFn: async () => {
      if (typeof dialog === "object") await api.session.update({ sessionID: dialog.id, title: input.trim() })
    },
    onSuccess: () => {
      setDialog(undefined)
      refresh()
    },
    onError: (error) => app.message.error(error.message),
  })
  function edit(row: SessionInfo, action: string) {
    if (action === "rename") {
      setInput(row.title ?? "")
      return setDialog(row)
    }
    if (action === "delete") {
      app.modal.confirm({
        title: "删除任务「" + (row.title || "未命名任务") + "」？",
        content: "这会永久删除任务和执行记录。",
        okText: "删除任务",
        cancelText: "取消",
        okButtonProps: { danger: true },
        onOk: async () => {
          await api.session.remove({ sessionID: row.id })
          if (row.id === sessionID) open("")
          refresh()
        },
      })
      return
    }
    api.session
      .update({ sessionID: row.id, archived: !row.time.archived })
      .then(() => {
        if (row.id === sessionID) open("")
        refresh()
      })
      .catch((error) => app.message.error(error.message))
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        !(event.metaKey || event.ctrlKey) ||
        !event.shiftKey ||
        event.key.toLowerCase() !== "o" ||
        page === "projects" ||
        dialog ||
        configure
      )
        return
      event.preventDefault()
      create()
    }
    window.addEventListener("keydown", shortcut)
    return () => window.removeEventListener("keydown", shortcut)
  }, [dialog, configure, page])

  function nav(id: Page) {
    const Icon = pages[id].icon
    return (
      <button
        className="nav-item"
        key={id}
        aria-current={page === id ? "page" : undefined}
        onClick={() => navigate(id)}
      >
        <Icon size={17} />
        {pages[id].label}
        {id === "inbox" && !!inbox.length && <span className="nav-count">{inbox.length}</span>}
      </button>
    )
  }
  const sidebar = (
    <aside className="work-rail">
      <Brand />
      <button className="project-picker" onClick={() => navigate("projects")} title={directory} aria-label="切换项目">
        <span className="project-logo">
          <FolderOpen size={18} />
        </span>
        <span>
          <b>{project}</b>
          {vcs.data?.branch.current ? (
            <small>
              <GitBranch size={12} />
              {vcs.data.branch.current}
            </small>
          ) : (
            <small>{current?.managed ? "独立工作空间" : "本地目录"}</small>
          )}
        </span>
        <ChevronDown size={15} />
      </button>
      <nav>
        <div className="rail-label">工作台</div>
        {nav("projects")}
        {nav("overview")}
        {nav("inbox")}
        {nav("schedules")}
        {nav("archive")}
        <div className="rail-label">项目资源</div>
        {nav("agents")}
        {nav("files")}
        {nav("outputs")}
      </nav>
      <div className="rail-end">
        <button className="nav-item" onClick={configureModels}>
          <Boxes size={17} />
          模型配置
        </button>
        <button
          className="nav-item"
          onClick={() => {
            setDrawer(false)
            setDialog("settings")
          }}
        >
          <Settings2 size={17} />
          设置
        </button>
      </div>
    </aside>
  )

  const shared = { api, directory, open }
  const team = { open, create, agents: agents.data?.team ?? [] }
  const modelProps = { ...shared, configure, onConfigure: setConfigure }
  const loading = (
    <div className="center">
      <Spin />
    </div>
  )
  function content() {
    if (page === "projects")
      return (
        <Projects
          api={api}
          directory={directory}
          projects={projects.data ?? []}
          loading={projects.isLoading}
          failed={projects.isError}
          retry={() => void projects.refetch()}
          onOpen={enter}
        />
      )
    if (page === "outputs") return <Outputs {...shared} />
    if (page === "files") return <Files {...shared} />
    if (sessions.isLoading) return loading
    if (sessions.isError) return <Button onClick={() => sessions.refetch()}>重新加载任务</Button>
    if (page === "schedules") return <Schedules {...shared} tasks={roots.map((task) => task.row)} />
    if (page === "agents") return <Team {...team} tasks={tasks} />
    const visible =
      page === "inbox"
        ? inbox
        : page === "archive"
          ? tasks.filter((task) => task.row.time.archived)
          : tasks.filter((task) => !task.row.parentID || needsAction(task.state))
    return (
      <TaskList
        {...team}
        view={page}
        tasks={visible}
        edit={edit}
        team={() => navigate("agents")}
        configure={configureModels}
        connections={connections.data?.length ?? 0}
        models={models.data?.filter((item) => item.enabled).length ?? 0}
      />
    )
  }
  function detail() {
    if (!selected)
      return session.isError ? (
        <div className="center">
          <Button onClick={() => open("")}>返回工作台</Button>
        </div>
      ) : (
        loading
      )
    return (
      <TaskDetail
        key={sessionID}
        {...modelProps}
        directory={selected.location.directory}
        row={selected}
        goal={progress.get(sessionID)}
        running={running}
        pending={waiting.has(sessionID)}
        stream={events.stream}
        dark={props.dark}
        edit={edit}
        back={() => open("")}
        configure={configure && dialog !== "new"}
      />
    )
  }
  return (
    <div className="workspace">
      {mobile ? (
        <Drawer
          placement="left"
          size={244}
          open={drawer}
          closable={false}
          styles={{ body: { padding: 0 } }}
          onClose={() => setDrawer(false)}
        >
          {sidebar}
        </Drawer>
      ) : (
        !collapsed && sidebar
      )}
      <main className="stage">
        <header className="bar">
          <button
            aria-label="切换侧栏"
            className="icon"
            onClick={() => (mobile ? setDrawer(true) : setCollapsed(!collapsed))}
          >
            <PanelLeft />
          </button>
          <span className="line" />
          {page !== "projects" && (
            <>
              <button title={directory} className="crumb" onClick={() => navigate("projects")}>
                {project}
              </button>
              <ChevronRight size={14} />
            </>
          )}
          <button className="crumb" onClick={() => navigate(page)}>
            {pages[page].label}
          </button>
          {sessionID && (
            <>
              <ChevronRight size={14} />
              <span className="crumb task-crumb">任务详情</span>
            </>
          )}
          <span className="spacer" />
          <span className={events.connected ? "status" : "status offline"}>
            {events.connected ? "已连接" : "重连中"}
          </span>
          <Tooltip title="刷新工作台">
            <button className="icon" aria-label="刷新工作台" onClick={() => cache.invalidateQueries()}>
              <RefreshCw />
            </button>
          </Tooltip>
          <button className="icon" aria-label="切换主题" onClick={props.toggle}>
            {props.dark ? <Sun /> : <Moon />}
          </button>
        </header>
        {sessionID ? (
          detail()
        ) : (
          <div key={directory + page} className="desk-scroll">
            <div className="desk-content">
              {page !== "projects" && (
                <div className="desk-title">
                  <h1>{pages[page].label}</h1>
                  {(page === "overview" || page === "agents") && (
                    <Tooltip title={navigator.platform.includes("Mac") ? "⌘ ⇧ O" : "Ctrl ⇧ O"}>
                      <button className="new-task" onClick={() => create()}>
                        <Plus size={17} />
                        新建任务
                      </button>
                    </Tooltip>
                  )}
                </div>
              )}
              {content()}
            </div>
          </div>
        )}
      </main>
      {dialog === "new" && (
        <Modal title="新建任务" width={680} open footer={null} onCancel={() => setDialog(undefined)}>
          <Composer
            {...modelProps}
            project={project}
            primary={agents.data?.primary}
            running={false}
            onCancel={() => setDialog(undefined)}
          />
        </Modal>
      )}
      {configure && dialog !== "new" && !selected && <Composer {...modelProps} settingsOnly running={false} />}
      <Modal open={dialog === "settings"} title="设置" footer={null} onCancel={() => setDialog(undefined)}>
        <div className="option">
          <span>模型配置</span>
          <Button onClick={configureModels}>管理 API 连接</Button>
        </div>
        <div className="option">
          <span>服务地址</span>
          <span>{window.location.host}</span>
        </div>
        <div className="option">
          <span>外观</span>
          <Button onClick={props.toggle}>{props.dark ? "切换至浅色" : "切换至深色"}</Button>
        </div>
        <div className="option">
          <span>当前项目</span>
          <Button onClick={() => navigate("projects")}>切换项目</Button>
        </div>
        <Button block icon={<LogOut size={16} />} onClick={props.disconnect}>
          断开连接
        </Button>
      </Modal>
      <Modal
        open={typeof dialog === "object"}
        title="重命名任务"
        okText="确定"
        cancelText="取消"
        okButtonProps={{ disabled: !input.trim() }}
        confirmLoading={change.isPending}
        onOk={() => change.mutate()}
        onCancel={() => setDialog(undefined)}
      >
        <Input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onPressEnter={() => input.trim() && change.mutate()}
        />
      </Modal>
    </div>
  )
}
