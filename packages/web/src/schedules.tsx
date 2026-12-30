import { isForbiddenError, type AutomationInfo, type OpenCodeClient, type SessionInfo } from "@opencode/client"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { App, Button, Input, InputNumber, Modal, Select, Spin, Tooltip } from "antd"
import { ArrowUpRight, CalendarClock, Pause, Play, Plus, RefreshCw, Trash2 } from "lucide-react"
import { useState } from "react"
import { brief } from "./tasks"
import "./schedules.css"

type Props = {
  api: OpenCodeClient
  directory: string
  tasks: SessionInfo[]
  open: (id: string) => void
}

const units = { minutes: "分钟", hours: "小时", days: "天" }
const milliseconds = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 }
const status = { active: "已启用", paused: "已暂停", done: "已结束" }
const outcomes = {
  fired: "已投递",
  late: "已延迟投递",
  skipped: "已跳过，上一条定时指令仍在等待处理",
  disabled: "已暂缓，项目关闭了自动化",
  failed: "投递失败",
  expired: "已过期，未补发逾期指令",
}
const stamp = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" })

function period(trigger: AutomationInfo["trigger"]) {
  if (trigger.type === "at") return "单次"
  if (trigger.type === "cron") return trigger.cron
  if (trigger.type === "event") return trigger.event
  const every = trigger.every
    .replace(/minutes?$/, units.minutes)
    .replace(/hours?$/, units.hours)
    .replace(/days?$/, units.days)
  return "每 " + every
}

export function Schedules(props: Props) {
  const app = App.useApp()
  const cache = useQueryClient()
  const [creating, setCreating] = useState(false)
  const api = props.api.experimental.automation
  const tasks = props.tasks.filter((task) => !brief(task)?.continuous)
  const unavailable = props.tasks.length
    ? "持续推进任务有独立的运行计划。请先创建普通任务，再设置定时指令。"
    : "先在任务总览中创建普通任务，再为它设置定时指令。"
  const queryKey = ["schedules", props.directory]
  const schedules = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      api.list({ directory: props.directory }, { signal }).catch((error: unknown) => {
        if (isForbiddenError(error)) return null
        throw error
      }),
    refetchInterval: (query) => (query.state.data?.some((item) => item.status === "active") ? 30_000 : false),
  })
  const plans =
    schedules.data
      ?.flatMap((item) => {
        if (item.trigger.type === "event" || item.action.type !== "prompt" || !item.action.to.session) return []
        return [{ item, destination: item.action.to.session, instruction: item.action.prompt }]
      })
      .reverse() ?? []
  const change = useMutation({
    mutationFn: async (input: { action: "pause" | "resume" | "delete"; automationID: string }) => {
      await api[input.action]({ automationID: input.automationID })
    },
    onSuccess: () => cache.invalidateQueries({ queryKey }),
    onError: (error) => app.message.error(error.message),
  })
  function remove(item: AutomationInfo) {
    app.modal.confirm({
      title: "删除计划「" + item.name + "」？",
      content: "删除后将停止后续触发，保留原任务和执行记录。",
      okText: "删除计划",
      cancelText: "取消",
      okButtonProps: { danger: true },
      onOk: () => change.mutateAsync({ action: "delete", automationID: item.id }),
    })
  }
  return (
    <section className="task-panel schedules">
      <div className="panel-heading">
        <h2>定时计划</h2>
        <span className="spacer" />
        <Button
          aria-label="刷新计划"
          icon={<RefreshCw size={15} />}
          loading={schedules.isFetching}
          onClick={() => schedules.refetch()}
        />
        <Button
          type="primary"
          icon={<Plus size={16} />}
          disabled={!tasks.length || !schedules.data}
          onClick={() => setCreating(true)}
        >
          新建计划
        </Button>
      </div>
      {!!plans.length && (
        <p className="schedule-note">
          {tasks.length
            ? "这里只记录指令投递情况。请打开关联任务查看执行结果。停止执行或归档任务后，计划仍会触发。"
            : unavailable}
        </p>
      )}
      {schedules.isLoading ? (
        <div className="desk-empty">
          <Spin />
        </div>
      ) : schedules.isError ? (
        <div className="desk-empty">
          <b>加载计划失败</b>
          <Button onClick={() => schedules.refetch()}>重试</Button>
        </div>
      ) : !plans.length ? (
        <div className="desk-empty">
          <div className="empty-illustration">
            <CalendarClock size={28} />
          </div>
          <b>{schedules.data === null ? "当前项目已关闭自动化" : "暂无定时计划"}</b>
          <p>
            {schedules.data === null
              ? "可在项目配置中开启 automations。"
              : tasks.length
                ? "选择已有的普通任务，按固定间隔向 Agent 下达指令。"
                : unavailable}
          </p>
        </div>
      ) : (
        plans.map(({ item, destination, instruction }) => {
          const task = props.tasks.find((task) => task.id === destination)
          const active = item.status === "active"
          return (
            <article key={item.id} className="schedule-row">
              <div className="schedule-info">
                <div>
                  <strong>{item.name}</strong>
                  <span data-status={item.status}>{status[item.status]}</span>
                </div>
                {instruction !== item.name && <p>{instruction}</p>}
                {item.lastOutcome && (
                  <p data-outcome={item.lastOutcome}>
                    上次调度 · {outcomes[item.lastOutcome]}
                    {item.lastOutcome === "failed" && item.lastOutput && <span role="alert">{item.lastOutput}</span>}
                  </p>
                )}
                <button className="go" onClick={() => props.open(destination)}>
                  {task?.title || "查看关联任务"}
                  <ArrowUpRight size={14} />
                </button>
              </div>
              <div className="schedule-time">
                <span>
                  {period(item.trigger)} · 已投递 {item.runCount} 次
                </span>
                {item.lastRunAt !== undefined && <span>上次投递 {stamp.format(item.lastRunAt)}</span>}
                {active && item.nextDueAt !== undefined && <span>计划投递 {stamp.format(item.nextDueAt)}</span>}
                <span>{item.expires !== undefined ? "截止时间 " + stamp.format(item.expires) : "未设截止时间"}</span>
              </div>
              <div className="schedule-actions">
                {item.status !== "done" && (
                  <Button
                    disabled={change.isPending}
                    icon={active ? <Pause size={14} /> : <Play size={14} />}
                    onClick={() => change.mutate({ action: active ? "pause" : "resume", automationID: item.id })}
                  >
                    {active ? "暂停" : "恢复"}
                  </Button>
                )}
                <Tooltip title="删除计划">
                  <Button
                    type="text"
                    aria-label="删除计划"
                    icon={<Trash2 size={15} />}
                    disabled={change.isPending}
                    onClick={() => remove(item)}
                  />
                </Tooltip>
              </div>
            </article>
          )
        })
      )}
      {creating && <NewSchedule key={props.directory} {...props} tasks={tasks} close={() => setCreating(false)} />}
    </section>
  )
}

function NewSchedule(props: Props & { close: () => void }) {
  const cache = useQueryClient()
  const [sessionID, setSessionID] = useState<string>()
  const [amount, setAmount] = useState<number | null>(1)
  const [unit, setUnit] = useState<keyof typeof units>("days")
  const [deadline, setDeadline] = useState("")
  const expires = deadline ? new Date(deadline) : undefined
  const valid = !expires || expires.valueOf() > Date.now() + (amount ?? 0) * milliseconds[unit]
  const [instruction, setInstruction] = useState("")
  const prompt = instruction.trim()
  const selected = props.tasks.find((task) => task.id === sessionID)
  const create = useMutation({
    mutationFn: (id: string) =>
      props.api.experimental.automation.create({
        name: prompt.split("\n")[0].slice(0, 40),
        sessionID: id,
        trigger: { type: "every", every: amount + " " + unit },
        expires: expires?.toISOString(),
        action: { type: "prompt", prompt, to: { session: id } },
      }),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ["schedules", props.directory] })
      props.close()
    },
  })
  const ready = !!selected && !!amount && Number.isSafeInteger(amount) && amount > 0 && valid && !!prompt
  return (
    <Modal
      open
      title="新建计划"
      okText="创建计划"
      cancelText="取消"
      okButtonProps={{ disabled: !ready, htmlType: "submit", form: "new-schedule" }}
      confirmLoading={create.isPending}
      onCancel={() => !create.isPending && props.close()}
    >
      <form
        id="new-schedule"
        className="schedule-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (selected && ready && !create.isPending) create.mutate(selected.id)
        }}
      >
        <div>
          关联任务
          <Select
            aria-label="关联任务"
            showSearch={{ optionFilterProp: "label" }}
            placeholder="选择已有任务"
            value={selected?.id}
            options={props.tasks.map((task) => ({ label: task.title || "未命名任务", value: task.id }))}
            onChange={setSessionID}
          />
        </div>
        <div>
          投递间隔
          <div className="schedule-frequency">
            每 <InputNumber aria-label="投递间隔" min={1} precision={0} value={amount} onChange={setAmount} />
            <Select<keyof typeof units>
              aria-label="间隔单位"
              value={unit}
              options={Object.entries(units).map(([value, label]) => ({ value, label }))}
              onChange={setUnit}
            />
          </div>
        </div>
        <label>
          截止时间（选填）
          <Input
            type="datetime-local"
            aria-label="截止时间"
            value={deadline}
            onChange={(event) => setDeadline(event.target.value)}
          />
          <p>使用本地时间（{stamp.resolvedOptions().timeZone}）。留空将持续投递，直到暂停或删除计划。</p>
          {!valid && <span role="alert">截止时间应晚于首次投递。首次投递在一个完整间隔后。</span>}
        </label>
        <label>
          定时指令
          <Input.TextArea
            autoSize={{ minRows: 4, maxRows: 8 }}
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
            placeholder="例如，检查最新数据，记录变化并更新报告"
          />
        </label>
        <p>
          后台按间隔向原任务追加指令，不等待任务完成。上一条定时指令仍在排队时会跳过本次投递。审批要求保持不变，暂停计划或到期后，已投递的指令仍可执行。
        </p>
        {create.error && <span role="alert">{create.error.message}</span>}
      </form>
    </Modal>
  )
}
