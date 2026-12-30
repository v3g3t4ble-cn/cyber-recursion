import type { ExperimentalProjectOverviewOutput, OpenCodeClient, Project } from "@opencode/client"
import { useMutation } from "@tanstack/react-query"
import { App, Button, Input, Modal, Spin, Tooltip } from "antd"
import { ArrowUpRight, Clock3, Folder, FolderOpen, GitBranch, LoaderCircle, Pencil, Plus, Search } from "lucide-react"
import { useState } from "react"
import "./projects.css"

type Props = {
  api: OpenCodeClient
  projects: ExperimentalProjectOverviewOutput
  directory: string
  loading: boolean
  failed: boolean
  retry: () => void
  onOpen: (directory: string) => void
}

type Action = "create" | "open" | Project
const stamp = new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short" })

function title(directory: string, project?: Project) {
  return project?.name || directory.split(/[\\/]/).filter(Boolean).at(-1) || directory
}

export function Projects(props: Props) {
  const app = App.useApp()
  const [search, setSearch] = useState("")
  const [dialog, setDialog] = useState<Action>()
  const [input, setInput] = useState("")
  const value = input.trim()
  const opening = dialog === "open"
  const renaming = typeof dialog === "object"
  const query = search.trim().toLowerCase()
  // A Git subdirectory can be the active location even though the catalog lists the repository root.
  const current = props.projects.find((entry) => entry.project.canonical === props.directory)
  const rows = [
    { directory: props.directory, entry: current },
    ...props.projects
      .filter((entry) => entry !== current)
      .map((entry) => ({ directory: entry.project.canonical, entry })),
  ].filter(
    (row) =>
      row.directory &&
      [title(row.directory, row.entry?.project), row.directory].some((item) => item.toLowerCase().includes(query)),
  )

  const change = useMutation({
    mutationFn: async (input: { action: Action; value: string }) => {
      if (input.action === "create") {
        const project = await props.api.experimental.project.create({ name: input.value })
        return project.canonical
      }
      if (input.action === "open") {
        const info = await props.api.location.get({ location: { directory: input.value } })
        return info.directory
      }
      await props.api.project.update({ projectID: input.action.id, name: input.value })
    },
    onSuccess: (directory) => {
      setDialog(undefined)
      if (directory) return props.onOpen(directory)
      props.retry()
      app.message.success("项目已重命名")
    },
    onError: (error) => {
      if (!dialog) app.message.error(error.message)
    },
  })
  function show(action: Action) {
    change.reset()
    setInput(typeof action === "object" ? title(action.canonical, action) : "")
    setDialog(action)
  }
  const valid = opening ? /^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(value) : value.length > 0 && value.length <= 80

  return (
    <>
      <div className="desk-title project-heading">
        <h1>项目中心</h1>
        <div className="project-actions">
          <Button icon={<FolderOpen size={16} />} disabled={change.isPending} onClick={() => show("open")}>
            打开已有目录
          </Button>
          <button className="new-task" disabled={change.isPending} onClick={() => show("create")}>
            <Plus size={17} />
            新建项目
          </button>
        </div>
      </div>
      <div className="project-tools">
        <h2>
          {query ? "搜索结果" : "全部项目"}
          {!props.loading && !props.failed && <span>{rows.length}</span>}
        </h2>
        <Input
          allowClear
          prefix={<Search size={15} />}
          aria-label="搜索项目"
          placeholder="搜索项目或目录"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {props.loading ? (
        <div className="desk-empty">
          <Spin />
        </div>
      ) : props.failed ? (
        <div className="task-panel desk-empty">
          <b>无法加载项目列表</b>
          <button onClick={props.retry}>重新加载</button>
        </div>
      ) : !rows.length ? (
        <div className="task-panel desk-empty">
          <div className="empty-illustration">{query ? <Search /> : <Folder />}</div>
          <b>{query ? "没有匹配的项目" : "暂无项目"}</b>
          {query ? <button onClick={() => setSearch("")}>清除搜索</button> : <p>新建项目即可自动分配工作目录。</p>}
        </div>
      ) : (
        <div className="project-grid">
          {rows.map(({ directory, entry }) => {
            const project = entry?.project
            const name = title(directory, project)
            const active = directory === props.directory
            const Icon = project?.vcs ? GitBranch : active ? FolderOpen : Folder
            const busy = change.isPending && change.variables.action === "open" && change.variables.value === directory
            return (
              <article className="task-panel project-card" key={project?.id ?? directory} data-current={active}>
                <button
                  className="project-open"
                  disabled={change.isPending}
                  onClick={() => change.mutate({ action: "open", value: directory })}
                >
                  <span className="project-meta">
                    <span className="project-logo">
                      <Icon size={20} />
                    </span>
                    {entry?.managed ? "自动分配" : (project?.vcs?.toUpperCase() ?? "本地目录")}
                    {active && <b>当前项目</b>}
                  </span>
                  <strong title={name}>{name}</strong>
                  <span className="project-path" title={directory}>
                    {entry?.managed ? "独立工作空间 · " + directory.split(/[\\/]/).at(-1)?.slice(0, 8) : directory}
                  </span>
                  <span className="project-foot">
                    {entry && <span>{entry.tasks} 个任务</span>}
                    <Clock3 size={14} />
                    {project?.time.active
                      ? stamp.format(project.time.active)
                      : active
                        ? "当前工作目录"
                        : "暂无使用记录"}
                    <span className="spacer" />
                    {busy ? <LoaderCircle className="spin" size={16} /> : <ArrowUpRight size={17} />}
                  </span>
                </button>
                {project && (
                  <Tooltip title="重命名项目">
                    <button
                      className="icon"
                      aria-label={"重命名项目 " + name}
                      disabled={change.isPending}
                      onClick={() => show(project)}
                    >
                      <Pencil />
                    </button>
                  </Tooltip>
                )}
              </article>
            )
          })}
        </div>
      )}
      {dialog && (
        <Modal
          open
          title={opening ? "打开已有目录" : renaming ? "重命名项目" : "新建项目"}
          cancelText="取消"
          okText={opening ? "打开目录" : renaming ? "保存名称" : "创建并进入"}
          okButtonProps={{ htmlType: "submit", form: "project-form", disabled: !valid }}
          confirmLoading={change.isPending}
          onCancel={() => !change.isPending && setDialog(undefined)}
        >
          <form
            id="project-form"
            onSubmit={(event) => {
              event.preventDefault()
              if (valid && !change.isPending) change.mutate({ action: dialog, value })
            }}
          >
            <label htmlFor="project-value">{opening ? "目录路径" : "项目名称"}</label>
            <Input
              autoFocus
              id="project-value"
              aria-label={opening ? "目录路径" : "项目名称"}
              value={input}
              readOnly={change.isPending}
              maxLength={opening ? undefined : 80}
              showCount={!opening}
              placeholder={opening ? "输入后台设备上的绝对路径" : "输入项目名称"}
              onChange={(e) => setInput(e.target.value)}
            />
            <p>
              {opening
                ? "使用指定的本地目录作为工作空间，保留其中的文件。"
                : renaming
                  ? "只修改显示名称，工作目录和已有任务保持不变。"
                  : "工作台会自动分配独立的工作空间。项目内的任务和子 Agent 共用该目录，同名项目也会分开存放。"}
            </p>
            {opening && value && !valid && <span role="alert">请输入完整的绝对路径。</span>}
            {change.error && <span role="alert">{change.error.message}</span>}
          </form>
        </Modal>
      )}
    </>
  )
}
