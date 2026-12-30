import { isForbiddenError, type ArtifactContent, type OpenCodeClient } from "@opencode/client"
import { useQuery } from "@tanstack/react-query"
import { Button, Input, Modal, Select, Spin } from "antd"
import {
  ArrowUpRight,
  ChevronRight,
  Download,
  FileText,
  Folder,
  FolderOpen,
  PackageOpen,
  RefreshCw,
  Search,
} from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"
import "./outputs.css"

type Props = {
  api: OpenCodeClient
  directory: string
  open: (id: string) => void
  sessionID?: string
}

const stamp = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" })

export function Outputs(props: Props) {
  return <Library key={JSON.stringify([props.directory, props.sessionID])} {...props} />
}

function Library(props: Props) {
  const [selected, setSelected] = useState<string>()
  const location = { directory: props.directory }
  const list = useQuery({
    queryKey: ["artifacts", props.directory, props.sessionID],
    queryFn: ({ signal }) =>
      props.api.experimental.artifacts
        .list({ location, sessionID: props.sessionID }, { signal })
        .then((result) => result.data)
        .catch((error: unknown) => {
          if (isForbiddenError(error)) return null
          throw error
        }),
  })
  const [search, setSearch] = useState("")
  const rows =
    list.data?.filter((item) => (item.title + " " + item.entry).toLowerCase().includes(search.trim().toLowerCase())) ??
    []
  const item = list.data?.find((row) => row.id === selected)
  return (
    <section className="output-library">
      <div className="output-tools">
        <span>{rows.length} 个产物</span>
        <Input
          allowClear
          prefix={<Search size={15} />}
          placeholder="搜索产物或入口文件"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Button
          aria-label="刷新产物"
          icon={<RefreshCw size={15} />}
          loading={list.isFetching}
          onClick={() => list.refetch()}
        />
      </div>
      {list.isPending ? (
        <Spin />
      ) : list.isError ? (
        <Notice>无法加载产物，请刷新重试。</Notice>
      ) : list.data === null ? (
        <Notice>当前工作目录未启用产物库。可在后台配置中启用 experimental.artifacts。</Notice>
      ) : !rows.length ? (
        <Notice>
          <PackageOpen size={32} strokeWidth={1.4} />
          <strong>{search ? "没有匹配的产物" : "暂无产物"}</strong>
          {!search && <span>Agent 发布的报告、网页和其他交付文件会显示在这里。</span>}
        </Notice>
      ) : (
        <div className="output-rows">
          {rows.map((row) => (
            <div className="output-row" key={row.id}>
              <button className="output-item" onClick={() => setSelected(row.id)}>
                <FileText size={18} />
                <span>
                  <strong>{row.title}</strong>
                  <small>{row.entry}</small>
                </span>
                <time>{stamp.format(row.time.updated)}</time>
              </button>
              {row.sessionID && !props.sessionID && (
                <Button type="text" size="small" onClick={() => row.sessionID && props.open(row.sessionID)}>
                  关联任务 <ArrowUpRight size={14} />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      {item && (
        <Modal
          open
          width={900}
          title={<span className="output-title">{item.title}</span>}
          footer={null}
          onCancel={() => setSelected(undefined)}
        >
          <Artifact key={item.id} api={props.api} directory={props.directory} id={item.id} />
        </Modal>
      )}
    </section>
  )
}

function Artifact(props: Pick<Props, "api" | "directory"> & { id: string }) {
  const result = useQuery({
    queryKey: ["artifacts", props.directory, "content", props.id],
    queryFn: async ({ signal }) =>
      (
        await props.api.experimental.artifacts.get(
          {
            location: { directory: props.directory },
            artifactID: props.id,
          },
          { signal },
        )
      ).data,
    gcTime: 0,
  })
  if (result.isPending)
    return (
      <Notice>
        <Spin />
      </Notice>
    )
  if (result.isError) return <Notice>无法读取产物，请重新打开。</Notice>
  return <ArtifactFiles {...props} content={result.data} />
}

function ArtifactFiles(props: Pick<Props, "api" | "directory"> & { content: ArtifactContent }) {
  const content = props.content
  const item = content.info
  const files = [...Object.keys(content.files), ...Object.keys(content.omitted)]
  const [selected, setSelected] = useState<string>()
  const entry = files.find((file) => file === item.entry) ?? files.find((file) => file.endsWith("/" + item.entry))
  const path = selected && files.includes(selected) ? selected : (entry ?? files[0])
  if (!path) return <Notice>此产物没有文件。</Notice>
  const base = entry?.slice(0, -item.entry.length) ?? ""
  return (
    <>
      <div className="output-picker">
        <Select
          aria-label="产物文件"
          showSearch
          value={path}
          onChange={setSelected}
          options={files.map((file) => ({ value: file, label: file }))}
        />
        <span>
          {content.source === "live" ? "最新版本" : "已保存的快照"} · {files.length} 个文件
        </span>
      </div>
      {Object.hasOwn(content.files, path) ? (
        <Preview key={path} path={path} data={content.files[path]} />
      ) : item.provider === "local" && path.startsWith(base) ? (
        <ReadFile
          key={path}
          api={props.api}
          directory={props.directory}
          path={path.slice(base.length)}
          artifactID={item.id}
        />
      ) : (
        <Notice>快照未包含此文件的内容（{content.omitted[path].toLocaleString()} 字节）。</Notice>
      )}
    </>
  )
}

export function Files(props: Props) {
  return <Directory key={props.directory} {...props} />
}

function Directory(props: Props) {
  const [path, setPath] = useState("")
  const [selected, setSelected] = useState<string>()
  const [search, setSearch] = useState("")
  const [limit, setLimit] = useState(100)
  const list = useQuery({
    queryKey: ["files", props.directory, path],
    queryFn: async ({ signal }) =>
      (await props.api.file.list({ location: { directory: props.directory }, path: path || undefined }, { signal }))
        .data,
  })
  const sep = props.directory.includes("\\") ? "\\" : "/"
  const crumbs = path.split(sep).filter(Boolean)
  const rows =
    list.data?.filter((file) => file.path.slice(path.length).toLowerCase().includes(search.trim().toLowerCase())) ?? []
  function browse(next: string) {
    setPath(next)
    setSearch("")
    setLimit(100)
  }
  return (
    <section className="output-library">
      <div className="output-tools">
        <span>{rows.length} 项</span>
        <Input
          allowClear
          prefix={<Search size={15} />}
          placeholder="筛选当前目录"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Button
          aria-label="刷新目录"
          icon={<RefreshCw size={15} />}
          loading={list.isFetching}
          onClick={() => list.refetch()}
        />
      </div>
      <div className="output-rows">
        <nav className="output-crumbs" aria-label="当前路径">
          <button onClick={() => browse("")} title={props.directory}>
            <FolderOpen size={16} />
            项目根目录
          </button>
          {crumbs.map((part, i) => (
            <button key={i} onClick={() => browse(crumbs.slice(0, i + 1).join(sep) + sep)}>
              <ChevronRight size={14} />
              {part}
            </button>
          ))}
        </nav>
        {list.isPending ? (
          <Notice>
            <Spin />
          </Notice>
        ) : list.isError ? (
          <Notice>目录无法读取，请返回上一级或刷新重试。</Notice>
        ) : rows.length === 0 ? (
          <Notice>{search ? "没有匹配的文件或目录" : "目录为空"}</Notice>
        ) : (
          rows.slice(0, limit).map((file) => (
            <button
              className="output-file"
              key={file.path}
              onClick={() => (file.type === "directory" ? browse(file.path) : setSelected(file.path))}
            >
              {file.type === "directory" ? <Folder size={17} /> : <FileText size={17} />}
              <span>{file.path.slice(path.length).replace(/[\\/]$/, "")}</span>
              {file.type === "directory" && <ChevronRight size={15} />}
            </button>
          ))
        )}
        {rows.length > limit && (
          <Button block type="text" onClick={() => setLimit((n) => n + 100)}>
            加载更多
          </Button>
        )}
      </div>
      {selected && (
        <Modal
          open
          width={900}
          title={<span className="output-title">{selected}</span>}
          footer={null}
          onCancel={() => setSelected(undefined)}
        >
          <ReadFile key={selected} api={props.api} directory={props.directory} path={selected} />
        </Modal>
      )}
    </section>
  )
}

function ReadFile(props: Pick<Props, "api" | "directory"> & { path: string; artifactID?: string }) {
  const location = { directory: props.directory }
  const read = useQuery({
    queryKey: ["preview", props.directory, props.artifactID, props.path],
    queryFn: ({ signal }) =>
      props.artifactID
        ? props.api.experimental.artifacts.view(
            { artifactID: props.artifactID, location, path: props.path },
            { signal },
          )
        : props.api.file.read({ location, path: props.path }, { signal }),
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  if (read.isPending)
    return (
      <Notice>
        <Spin />
      </Notice>
    )
  if (read.isError)
    return (
      <Notice>
        无法读取文件。
        <Button size="small" onClick={() => read.refetch()}>
          重试
        </Button>
      </Notice>
    )
  return <Preview path={props.path} data={read.data} />
}

function Preview(props: { path: string; data: Uint8Array | string }) {
  const [url, setURL] = useState("")
  const image = props.path
    .match(/\.(png|gif|webp|jpe?g|avif)$/i)?.[1]
    .toLowerCase()
    .replace("jpg", "jpeg")
  useEffect(() => {
    const blob = new Blob([typeof props.data === "string" ? props.data : new Uint8Array(props.data)], {
      type: image ? "image/" + image : "application/octet-stream",
    })
    const link = URL.createObjectURL(blob)
    setURL(link)
    return () => URL.revokeObjectURL(link)
  }, [props.data, image])
  const bytes = props.data
  const text =
    typeof bytes === "string"
      ? bytes
      : bytes.subarray(0, 8192).includes(0) || image
        ? undefined
        : new TextDecoder().decode(bytes.subarray(0, 256 * 1024))
  return (
    <div className="output-preview">
      <div>
        <span>
          {typeof bytes !== "string" && text !== undefined && bytes.length > 256 * 1024
            ? "仅预览前 256 KB"
            : "只读预览"}
        </span>
        {url && (
          <a download={props.path.split(/[\\/]/).at(-1)} href={url}>
            <Download size={15} />
            下载文件
          </a>
        )}
      </div>
      {image ? (
        <img alt={props.path} src={url || undefined} />
      ) : text === undefined ? (
        <Notice>暂不支持预览此格式，请下载后查看。</Notice>
      ) : text ? (
        <pre>{text}</pre>
      ) : (
        <Notice>文件为空。</Notice>
      )}
    </div>
  )
}

function Notice(props: { children: ReactNode }) {
  return <div className="output-notice">{props.children}</div>
}
