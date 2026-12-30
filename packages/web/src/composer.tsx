import { Sender } from "@ant-design/x"
import type { AgentInfo, ModelRef, OpenCodeClient, SessionInfo } from "@opencode/client"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { App, Button, Input, Select, Switch, Tag, Tooltip } from "antd"
import { ArrowUp, ChevronDown, FolderOpen, Layers, Paperclip, Play, Settings2, Square } from "lucide-react"
import { useRef, useState } from "react"
import { ModelSettings } from "./model-settings"
import "./composer.css"

type Props = {
  api: OpenCodeClient
  session?: SessionInfo
  directory: string
  running: boolean
  open: (id: string) => void
  configure: boolean
  onConfigure: (open: boolean) => void
  primary?: AgentInfo
  project?: string
  onCancel?: () => void
  settingsOnly?: boolean
}

function read(file: File) {
  return new Promise<{ name: string; uri: string }>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve({ name: file.name, uri: String(reader.result) })
    reader.onerror = () => reject(new Error("无法读取 " + file.name))
    reader.readAsDataURL(file)
  })
}

function key(model: ModelRef) {
  return model.providerID + "/" + model.id
}

export function Composer(props: Props) {
  const api = props.api
  const app = App.useApp()
  const cache = useQueryClient()
  const upload = useRef<HTMLInputElement>(null)
  const [title, setTitle] = useState("")
  const [text, setText] = useState("")
  const [acceptance, setAcceptance] = useState("")
  const [continuous, setContinuous] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const storage = "cyber:model:" + props.directory
  const [preference, setPreference] = useState(() => localStorage.getItem(storage))
  const [dropdown, setDropdown] = useState(false)
  // Admission can fail after creation. Retry the initial instruction on that same task.
  const [created, setCreated] = useState<SessionInfo>()
  const session = props.session ?? created
  const location = { directory: props.directory }
  const commands = useQuery({
    queryKey: ["catalog", props.directory, "commands"],
    enabled: !props.settingsOnly && !props.session,
    queryFn: async ({ signal }) => (await api.command.list({ location }, { signal })).data,
  })
  const supportsGoal = commands.data?.some((item) => item.name === "goal")
  const connections = useQuery({
    queryKey: ["catalog", "connections"],
    queryFn: ({ signal }) => api.experimental.credential.model.list({ signal }),
  })
  const models = useQuery({
    queryKey: ["catalog", props.directory, "models"],
    queryFn: async ({ signal }) => (await api.model.list({ location }, { signal })).data,
    select: (items) => items.filter((item) => item.enabled && (!item.type || item.type === "chat")),
  })
  const loading = connections.isLoading || models.isLoading
  const names = new Map(connections.data?.map((item) => [item.providerID, item.name]))
  const available = models.data?.filter((item) => names.has(item.providerID)) ?? []
  const selection = session ? session.model && key(session.model) : preference
  // Never reroute an existing task or a saved choice to a different connection.
  const selectedModel = !session && !selection ? available[0] : available.find((item) => key(item) === selection)
  const selectedAgent = session?.agent ?? props.primary?.id
  const switcher = useMutation({
    mutationFn: async (next: ModelRef) => {
      if (session) await api.session.switchModel({ sessionID: session.id, model: next })
      localStorage.setItem(storage, key(next))
      setPreference(key(next))
      if (created) setCreated(await api.session.get({ sessionID: created.id }))
      if (!session) return
      await cache.invalidateQueries({ queryKey: ["session", session.id] })
      void cache.invalidateQueries({ queryKey: ["sessions"] })
    },
    onError: (error) => app.message.error(error.message),
  })
  function add(items: FileList) {
    const all = [...files, ...Array.from(items)]
    if (all.some((file) => file.size > 20 * 1024 * 1024)) return app.message.warning("单个附件不能超过 20 MB")
    setFiles(all)
  }
  const send = useMutation({
    mutationFn: async (model: ModelRef) => {
      const attachments = await Promise.all(files.map(read))
      const task = { objective: text.trim(), acceptance: acceptance.trim(), continuous }
      const instruction = props.session
        ? task.objective
        : ["任务「" + title.trim() + "」", task.objective, task.acceptance && "验收标准\n" + task.acceptance]
            .filter(Boolean)
            .join("\n\n")
      if (continuous && instruction.length > 4000)
        throw new Error("持续目标超过 4000 字符，请缩短任务名称、目标或验收标准")
      const target =
        session ??
        (await api.session.create({
          location,
          model,
          agent: selectedAgent,
          title: title.trim(),
          metadata: { task },
        }))
      if (!session) setCreated(target)
      const input = { sessionID: target.id, text: instruction, files: attachments }
      if (continuous) {
        await api.session.command({ ...input, name: "goal", delivery: "steer" })
        return target.id
      }
      await api.session.prompt({ ...input, delivery: "steer" })
      return target.id
    },
    onSuccess: (id) => {
      setText("")
      setFiles([])
      props.open(id)
      void cache.invalidateQueries({ queryKey: ["active"] })
      if (continuous) void cache.invalidateQueries({ queryKey: ["goal", id] })
      void cache.invalidateQueries({ queryKey: ["sessions"] })
      void cache.invalidateQueries({ queryKey: ["inbox", id] })
      void cache.invalidateQueries({ queryKey: ["messages", id] })
    },
    onError: (error) => app.message.error(error.message),
  })
  const stop = useMutation({
    mutationFn: () => api.session.interrupt({ sessionID: props.session!.id }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ["active"] }),
    onError: (error) => app.message.error(error.message),
  })
  const locked = send.isPending || switcher.isPending
  const ready =
    !loading &&
    !locked &&
    (!continuous || supportsGoal) &&
    !!(props.session ? text.trim() || files.length : title.trim() && text.trim() && selectedAgent)
  function configure() {
    setDropdown(false)
    props.onConfigure(true)
  }
  function submit() {
    if (!ready) return
    if (!available.length) {
      configure()
      return app.message.warning(names.size ? "暂无可用模型，请检查 API 连接" : "请先添加 API 连接")
    }
    if (!selectedModel) {
      setDropdown(true)
      return app.message.warning("请重新选择模型")
    }
    send.mutate({ providerID: selectedModel.providerID, id: selectedModel.id })
  }
  const settings = props.configure && (
    <ModelSettings
      api={api}
      connections={connections.data}
      failed={connections.isError}
      models={available}
      selected={selectedModel}
      switching={switcher.isPending}
      onClose={() => props.onConfigure(false)}
      onUse={(next) => switcher.mutate(next, { onSuccess: () => props.onConfigure(false) })}
    />
  )
  if (props.settingsOnly) return settings
  const picker = (
    <input
      hidden
      ref={upload}
      type="file"
      multiple
      disabled={send.isPending}
      onChange={(event) => {
        if (event.target.files) add(event.target.files)
        event.target.value = ""
      }}
    />
  )
  const attachments = !!files.length && (
    <div className="attachments">
      {files.map((file, index) => (
        <Tag key={index} closable={!send.isPending} onClose={() => setFiles(files.filter((_, i) => i !== index))}>
          {file.name}
        </Tag>
      ))}
    </div>
  )
  const modelPicker = (
    <Select
      aria-label="选择模型"
      className="model"
      variant={props.session ? "borderless" : "outlined"}
      prefix={<Layers size={16} />}
      suffixIcon={<ChevronDown size={13} />}
      placeholder={loading ? "加载模型…" : available.length ? "请重新选择模型" : "配置模型"}
      value={selectedModel ? key(selectedModel) : undefined}
      loading={loading}
      disabled={locked}
      open={dropdown}
      onOpenChange={setDropdown}
      showSearch={{ optionFilterProp: ["label", "value", "provider"] }}
      popupMatchSelectWidth={props.session ? 288 : true}
      placement="topLeft"
      options={available.map((item) => ({
        value: key(item),
        label: item.name,
        provider: names.get(item.providerID),
        title: item.id,
      }))}
      popupRender={(menu) => (
        <>
          {menu}
          <div className="model-settings-link">
            <Button
              type="text"
              block
              icon={<Settings2 size={15} />}
              onMouseDown={(event) => event.preventDefault()}
              onClick={configure}
            >
              模型配置
            </Button>
          </div>
        </>
      )}
      optionRender={(option) => (
        <div className="model-name">
          {option.label}
          <small>{option.data.provider}</small>
        </div>
      )}
      notFoundContent={names.size ? "没有匹配的模型" : "请先添加 API 连接"}
      onChange={(value) => {
        const item = available.find((entry) => key(entry) === value)
        if (item) switcher.mutate({ providerID: item.providerID, id: item.id })
      }}
    />
  )
  if (!props.session) {
    const needsConnection = !loading && !available.length
    return (
      <>
        {settings}
        <form
          className="task-entry"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
          onPaste={(event) => {
            if (event.clipboardData.files.length) {
              event.preventDefault()
              add(event.clipboardData.files)
            }
          }}
        >
          <div className="task-path" title={props.directory}>
            <FolderOpen size={15} />
            <span>{props.project || props.directory}</span>
          </div>
          {!selectedAgent && <span className="hint">等待项目加载可用的工程 Agent…</span>}
          {selectedAgent === "plan" && <span className="hint">项目默认配置仅允许规划，不会实施修改。</span>}
          {props.primary && selectedAgent !== "build" && selectedAgent !== "plan" && (
            <span className="hint">使用项目指定的 {props.primary.name}</span>
          )}
          <label>
            任务名称
            <Input
              autoFocus
              required
              placeholder="整理产品发布清单"
              readOnly={send.isPending || !!created}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label>
            目标与要求
            <Input.TextArea
              required
              autoSize={{ minRows: 4, maxRows: 9 }}
              placeholder="描述要解决的问题、可用资料、范围和交付物"
              readOnly={send.isPending || !!created}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </label>
          <label>
            <span>
              验收标准 <small>选填</small>
            </span>
            <Input.TextArea
              autoSize={{ minRows: 2, maxRows: 6 }}
              placeholder="如何判断任务已经完成？"
              readOnly={send.isPending || !!created}
              value={acceptance}
              onChange={(event) => setAcceptance(event.target.value)}
            />
          </label>
          <div className="task-model">模型{modelPicker}</div>
          <div className="goal-switch">
            <div>
              <b>持续推进目标</b>
              <p>
                {!supportsGoal
                  ? "等待后台加载目标功能"
                  : continuous
                    ? "每轮由模型复核，未达标时最多续推 50 次。连续 3 次无进展或遇到阻碍会暂停，复核会消耗模型额度。"
                    : "自动复核执行结果，未达标时继续工作。"}
              </p>
            </div>
            <Switch
              aria-label="持续推进目标"
              checked={continuous}
              disabled={!supportsGoal || locked || !!created}
              onChange={setContinuous}
            />
          </div>
          {attachments}
          <div className="task-entry-actions">
            {picker}
            <Button
              type="text"
              icon={<Paperclip size={15} />}
              onClick={() => upload.current?.click()}
              disabled={send.isPending}
            >
              添加附件
            </Button>
            <span className="spacer" />
            <Button disabled={send.isPending} onClick={props.onCancel}>
              取消
            </Button>
            {needsConnection ? (
              <Button type="primary" icon={<Settings2 size={15} />} onClick={configure}>
                配置模型
              </Button>
            ) : (
              <Button
                type="primary"
                htmlType="submit"
                icon={<Play size={14} fill="currentColor" />}
                loading={send.isPending}
                disabled={!ready}
              >
                启动任务
              </Button>
            )}
          </div>
        </form>
      </>
    )
  }
  return (
    <section className="composer task-instruction">
      {settings}
      {picker}
      <div className="input-shell">
        {attachments}
        <Sender
          suffix={false}
          autoSize={{ minRows: 1, maxRows: 7 }}
          value={text}
          onChange={setText}
          onSubmit={submit}
          onPasteFile={add}
          readOnly={send.isPending}
          placeholder={props.running ? "补充执行要求，或调整任务方向…" : "补充指令，继续执行任务…"}
          footer={
            <div className="toolbar">
              <Tooltip title="添加附件">
                <button
                  aria-label="添加附件"
                  className="icon"
                  disabled={send.isPending}
                  onClick={() => upload.current?.click()}
                >
                  <Paperclip />
                </button>
              </Tooltip>
              <span className="line" />
              {modelPicker}
              <span className="spacer" />
              {props.running && (
                <Tooltip title="停止执行">
                  <button
                    className="send task-interrupt"
                    aria-label="停止执行"
                    disabled={stop.isPending}
                    onClick={() => stop.mutate()}
                  >
                    <Square size={13} fill="currentColor" />
                  </button>
                </Tooltip>
              )}
              {(!props.running || ready) && (
                <button className="send" aria-label="发送指令" disabled={!ready} onClick={submit}>
                  <ArrowUp strokeWidth={2.4} size={18} />
                </button>
              )}
            </div>
          }
        />
      </div>
    </section>
  )
}
