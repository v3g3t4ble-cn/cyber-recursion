import type { OpenCodeClient, SessionInfo } from "@opencode/client"
import type { Goal } from "@opencode/schema/goal"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { App, Button, Drawer, Grid, Spin } from "antd"
import {
  ArrowLeft,
  ArrowUpRight,
  ClipboardCheck,
  FileDiff,
  Info,
  Layers3,
  ListTree,
  PanelRight,
  Workflow,
} from "lucide-react"
import { lazy, Suspense, useState } from "react"
import { Composer } from "./composer"
import { Changes } from "./changes"
import type { Stream } from "./events"
import { Outputs } from "./outputs"
import { Badge, TaskMenu, agentName, brief, status, time, type Edit } from "./tasks"

const Thread = lazy(() => import("./thread"))
type Props = {
  api: OpenCodeClient
  directory: string
  open: (id: string) => void
  row: SessionInfo
  goal?: Goal.State | null
  running: boolean
  pending: boolean
  stream?: Stream
  dark: boolean
  edit: Edit
  back: () => void
  configure: boolean
  onConfigure: (value: boolean) => void
}
const tabs = [
  { key: "trace", name: "执行日志", icon: ListTree },
  { key: "jobs", name: "后台作业", icon: Workflow },
  { key: "outputs", name: "任务产物", icon: Layers3 },
  { key: "changes", name: "文件变更", icon: FileDiff },
]

export function TaskDetail(props: Props) {
  const app = App.useApp()
  const cache = useQueryClient()
  const row = props.row
  const sessionID = row.id
  const task = brief(row)
  const goal = props.goal
  const state = status(row, props.running, props.pending, goal)
  const [tab, setTab] = useState("trace")
  const [inspect, setInspect] = useState(false)
  const mobile = !Grid.useBreakpoint().lg
  const jobs = useQuery({
    queryKey: ["jobs", sessionID],
    queryFn: ({ signal }) => props.api.experimental.job.list({ sessionID, descendants: true }, { signal }),
    refetchInterval: props.running ? 7000 : false,
  })
  const review = useMutation({
    mutationFn: () =>
      props.api.session.update({ sessionID, metadata: { ...row.metadata, acceptedRun: row.time.idle ?? null } }),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ["session", sessionID] })
      void cache.invalidateQueries({ queryKey: ["sessions"] })
      app.message.success("已通过验收")
      setInspect(false)
    },
    onError: (error) => app.message.error(error.message),
  })
  const control = useMutation({
    mutationFn: (text: "pause" | "resume") => props.api.session.command({ sessionID, name: "goal", text }),
    onSuccess: async (_, action) => {
      await cache.invalidateQueries({ queryKey: ["goal", sessionID] })
      void cache.invalidateQueries({ queryKey: ["active"] })
      app.message.success(action === "resume" ? "目标已恢复" : "已暂停自动续推，当前执行可单独停止")
    },
    onError: (error) => app.message.error(error.message),
  })
  const inspector = (
    <div className="inspector">
      <h2>任务信息</h2>
      {task?.continuous && (
        <section className="goal-progress">
          <b>
            {!goal
              ? "目标状态待核对"
              : goal.status === "complete"
                ? "模型复核通过"
                : goal.status === "paused"
                  ? "目标已暂停"
                  : "持续推进中"}
          </b>
          {goal ? (
            <>
              <small>
                本阶段已续推 {goal.rounds} / {goal.maxRounds} 次
              </small>
              {goal.reason && <p>{goal.reason}</p>}
              {goal.status === "active" && (
                <Button block loading={control.isPending} onClick={() => control.mutate("pause")}>
                  暂停自动续推
                </Button>
              )}
              {goal.status === "paused" && (
                <>
                  <small>恢复后重新计算续推次数。</small>
                  <Button
                    block
                    disabled={props.running}
                    loading={control.isPending}
                    onClick={() => control.mutate("resume")}
                  >
                    恢复目标
                  </Button>
                </>
              )}
            </>
          ) : (
            <Button block onClick={() => cache.invalidateQueries({ queryKey: ["goal", sessionID] })}>
              刷新目标状态
            </Button>
          )}
        </section>
      )}
      {task?.objective && (
        <>
          <h3>任务目标</h3>
          <p>{task.objective}</p>
        </>
      )}
      {task?.acceptance && (
        <>
          <h3>验收标准</h3>
          <p>{task.acceptance}</p>
          {state === "review" ? (
            <Button
              block
              type="primary"
              icon={<ClipboardCheck size={16} />}
              loading={review.isPending}
              onClick={() => review.mutate()}
            >
              通过验收
            </Button>
          ) : (
            state === "succeeded" && (
              <span className="accepted">
                <ClipboardCheck size={15} />
                已验收
              </span>
            )
          )}
        </>
      )}
      <dl>
        <div>
          <dt>执行 Agent</dt>
          <dd>{agentName(row.agent)}</dd>
        </div>
        <div>
          <dt>模型</dt>
          <dd>{row.model?.id || "未选择"}</dd>
        </div>
        <div>
          <dt>创建时间</dt>
          <dd>{time(row.time.created)}</dd>
        </div>
        <div>
          <dt>最近更新</dt>
          <dd>{time(row.time.updated)}</dd>
        </div>
        <div>
          <dt>输入 Token</dt>
          <dd>{row.tokens.input.toLocaleString()}</dd>
        </div>
        <div>
          <dt>输出 Token</dt>
          <dd>{row.tokens.output.toLocaleString()}</dd>
        </div>
      </dl>
      <h3>工作目录</h3>
      <p>{props.directory}</p>
      {row.parentID && (
        <button className="go" onClick={() => row.parentID && props.open(row.parentID)}>
          查看父任务 <ArrowUpRight size={14} />
        </button>
      )}
    </div>
  )

  return (
    <div className="task-detail">
      <div className="detail-top">
        <button className="icon" aria-label="返回工作台" onClick={props.back}>
          <ArrowLeft />
        </button>
        <h1 title={row.title}>{row.title || "未命名任务"}</h1>
        <Badge state={state} />
        <span className="spacer" />
        {mobile && (
          <button className="icon" aria-label="任务信息" onClick={() => setInspect(true)}>
            <PanelRight />
          </button>
        )}
        <TaskMenu row={row} edit={props.edit} />
      </div>
      <div className="detail-area">
        <div className="run-panel">
          <div className="run-tabs">
            {tabs.map((item) => {
              const Icon = item.icon
              return (
                <button key={item.key} aria-pressed={tab === item.key} onClick={() => setTab(item.key)}>
                  <Icon size={16} />
                  {item.name}
                  {item.key === "jobs" && !!jobs.data?.length && <small>{jobs.data.length}</small>}
                </button>
              )
            })}
          </div>
          {props.pending && tab !== "trace" && (
            <button className="attention" onClick={() => setTab("trace")}>
              <Info size={15} />
              有待确认的请求，前往执行日志
            </button>
          )}
          {state === "review" &&
            (mobile ? (
              <button className="attention" onClick={() => setInspect(true)}>
                <ClipboardCheck size={15} />
                执行结束，查看验收标准
              </button>
            ) : (
              <div className="attention">
                <ClipboardCheck size={15} />
                请核对产物与验收标准。如需修改，可在下方补充指令。
              </div>
            ))}
          {mobile && goal?.status === "paused" && (
            <button className="attention" onClick={() => setInspect(true)}>
              <Info size={15} />
              查看暂停原因与恢复选项
            </button>
          )}
          <div className="log-stack" hidden={tab !== "trace"}>
            <Suspense
              fallback={
                <div className="center">
                  <Spin />
                </div>
              }
            >
              <Thread
                api={props.api}
                sessionID={sessionID}
                running={props.running}
                dark={props.dark}
                stream={props.stream}
              />
            </Suspense>
          </div>
          {tab === "jobs" && (
            <div className="run-scroll">
              {jobs.isLoading ? (
                <Spin />
              ) : jobs.isError ? (
                <Button onClick={() => jobs.refetch()}>重新加载</Button>
              ) : !jobs.data?.length ? (
                <div className="desk-empty">
                  <Workflow />
                  <b>暂无后台作业</b>
                  <p>子 Agent、命令和生成作业将在此显示。</p>
                </div>
              ) : (
                jobs.data.map((job) => (
                  <div className="job-row" key={job.id}>
                    <Badge
                      state={
                        job.status === "running"
                          ? "running"
                          : job.status === "completed"
                            ? "succeeded"
                            : job.status === "cancelled"
                              ? "interrupted"
                              : "failed"
                      }
                    />
                    <span>
                      <b>
                        {job.title ||
                          (job.kind === "subagent" ? job.description : job.kind === "shell" ? job.command : job.kind)}
                      </b>
                      <small>
                        {time(job.time.started)} · {job.kind === "subagent" ? job.agent : job.kind}{" "}
                        {job.progress?.message}
                      </small>
                    </span>
                    {job.kind === "subagent" && (
                      <button className="go" onClick={() => props.open(job.childSessionID)}>
                        查看子任务 <ArrowUpRight size={15} />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
          {tab === "outputs" && (
            <div className="run-scroll">
              <Outputs api={props.api} directory={props.directory} sessionID={sessionID} open={props.open} />
            </div>
          )}
          {tab === "changes" && (
            <div className="run-scroll">
              <Changes api={props.api} sessionID={sessionID} running={props.running} />
            </div>
          )}
          <Composer
            api={props.api}
            directory={props.directory}
            session={row}
            running={props.running}
            open={props.open}
            configure={props.configure}
            onConfigure={props.onConfigure}
          />
        </div>
        {mobile ? (
          <Drawer open={inspect} onClose={() => setInspect(false)} size={320} styles={{ body: { padding: 0 } }}>
            {inspector}
          </Drawer>
        ) : (
          inspector
        )}
      </div>
    </div>
  )
}
