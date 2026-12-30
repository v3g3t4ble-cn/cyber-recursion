import type { FileDiffInfo, OpenCodeClient } from "@opencode/client"
import { useQuery } from "@tanstack/react-query"
import { Button, Spin } from "antd"
import { ChevronRight, FileDiff, RefreshCw } from "lucide-react"
import { useState } from "react"
import "./changes.css"

const status = { added: "新增", deleted: "删除", modified: "修改" }

export function Changes(props: { api: OpenCodeClient; sessionID: string; running: boolean }) {
  // Reading the active step may capture a working copy. Refresh on transitions or on demand.
  const changes = useQuery({
    queryKey: ["changes", props.sessionID, props.running],
    queryFn: ({ signal }) => props.api.session.diff({ sessionID: props.sessionID, context: 3 }, { signal }),
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  const files = changes.data?.filter((file) => !file.more) ?? []
  return (
    <section className="changes">
      <div className="changes-header">
        <div>
          <strong>最近一条用户指令所在轮次</strong>
          <p>同一轮的补充指令会合并显示。后续独立触发的自动执行可能不在此范围内。</p>
        </div>
        <Button
          aria-label="刷新文件变更"
          icon={<RefreshCw size={15} />}
          loading={changes.isFetching}
          onClick={() => changes.refetch()}
        />
      </div>
      {changes.isPending ? (
        <div className="desk-empty">
          <Spin />
        </div>
      ) : changes.isError ? (
        <div className="desk-empty" role="alert">
          无法获取文件变更，请刷新重试。
        </div>
      ) : (
        <>
          {!!files.length && (
            <div className="changes-total">
              {files.length} 个文件
              <span className="diff-add">+{files.reduce((sum, file) => sum + file.additions, 0)}</span>
              <span className="diff-del">−{files.reduce((sum, file) => sum + file.deletions, 0)}</span>
            </div>
          )}
          {changes.data.map((file) =>
            file.more ? (
              <p key={file.file}>目录 {file.file} 还有未列出的文件。</p>
            ) : (
              <ChangedFile key={file.file} file={file} />
            ),
          )}
          {!changes.data.length && (
            <div className="desk-empty">
              <FileDiff size={28} strokeWidth={1.5} />
              <b>暂无可对比的文件变更</b>
              <p>没有用户指令、缺少快照或文件未发生变化时，列表为空。</p>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function ChangedFile({ file }: { file: FileDiffInfo }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="changed-file" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <ChevronRight size={15} />
        <small>{status[file.status]}</small>
        <bdi>{file.file}</bdi>
        <span className="diff-add">+{file.additions}</span>
        <span className="diff-del">−{file.deletions}</span>
      </summary>
      {open && <Patch text={file.patch} />}
    </details>
  )
}

function Patch({ text }: { text: string }) {
  const [limit, setLimit] = useState(400)
  const start = text.search(/^@@ -/m)
  if (start < 0) return <p>无可预览的文本差异。文件可能是二进制文件、内容过大或仅属性发生变化。</p>
  const lines = text
    .slice(start)
    .replace(/\r?\n$/, "")
    .split("\n", limit + 1)
  let before = 0
  let after = 0
  return (
    <>
      <pre tabIndex={0}>
        {lines.slice(0, limit).map((line, index) => {
          const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
          if (hunk) {
            before = Number(hunk[1])
            after = Number(hunk[2])
            return (
              <span className="diff-hunk" key={index}>
                {line}
              </span>
            )
          }
          const added = line.startsWith("+")
          const removed = line.startsWith("-")
          const unchanged = line.startsWith(" ")
          return (
            <span key={index} className={added ? "diff-add" : removed ? "diff-del" : undefined}>
              <i aria-hidden>{(removed || unchanged) && before++}</i>
              <i aria-hidden>{(added || unchanged) && after++}</i>
              {line}
            </span>
          )
        })}
      </pre>
      {lines.length > limit && (
        <Button type="text" block onClick={() => setLimit(limit + 400)}>
          当前仅显示前 {limit} 行，继续加载
        </Button>
      )}
    </>
  )
}
