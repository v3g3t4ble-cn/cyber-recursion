import type { ModelApiFormat, ModelApiInfo, ModelInfo, ModelRef, OpenCodeClient } from "@opencode/client"
import { useQueryClient } from "@tanstack/react-query"
import { App, Button, Input, Modal, Select, Spin } from "antd"
import { ChevronRight, KeyRound, Link2, Pencil, Plus, Trash2 } from "lucide-react"
import { useState } from "react"

const formats = {
  openai: { name: "OpenAI Chat Completions", path: "/chat/completions", example: "https://api.openai.com/v1" },
  responses: { name: "OpenAI Responses", path: "/responses", example: "https://api.openai.com/v1" },
  anthropic: { name: "Anthropic Messages", path: "/messages", example: "https://api.anthropic.com/v1" },
  gemini: {
    name: "Google Gemini",
    path: ":streamGenerateContent",
    example: "https://generativelanguage.googleapis.com/v1beta",
  },
} satisfies Record<ModelApiFormat, { name: string; path: string; example: string }>

type Props = {
  api: OpenCodeClient
  connections?: ModelApiInfo[]
  failed: boolean
  models: ModelInfo[]
  selected?: ModelRef
  switching: boolean
  onUse: (model: ModelRef) => void
  onClose: () => void
}

export function ModelSettings(props: Props) {
  const cache = useQueryClient()
  const app = App.useApp()
  const [editor, setEditor] = useState<ModelApiInfo | "new">()
  const [saving, setSaving] = useState(false)
  const editing = editor || props.connections?.length === 0

  function refresh() {
    return cache.invalidateQueries({ queryKey: ["catalog"] })
  }

  function remove(item: ModelApiInfo) {
    app.modal.confirm({
      title: "删除连接「" + item.name + "」？",
      content: "这会从后台移除密钥。所有工作目录中使用此连接的会话都需要重新选择模型。",
      okText: "删除连接",
      cancelText: "取消",
      okButtonProps: { danger: true },
      onOk: async () => {
        await props.api.credential.remove({ credentialID: item.credentialID })
        await refresh()
      },
    })
  }

  return (
    <Modal
      open
      title={editor === "new" ? "添加连接" : editor ? "编辑连接" : "模型配置"}
      width={560}
      footer={null}
      closable={!saving}
      onCancel={() => !saving && props.onClose()}
    >
      {!props.connections ? (
        props.failed ? (
          <Button onClick={refresh}>重新加载连接</Button>
        ) : (
          <Spin />
        )
      ) : editing ? (
        <ConnectionForm
          item={editor === "new" ? undefined : editor}
          api={props.api}
          saving={saving}
          onSaving={setSaving}
          onCancel={() => (props.connections?.length ? setEditor(undefined) : props.onClose())}
          onSaved={async () => {
            await refresh()
            setEditor(undefined)
            app.message.success("连接已保存")
          }}
        />
      ) : (
        <div className="connections">
          {props.connections.map((item) => (
            <Connection
              key={item.credentialID}
              item={item}
              models={props.models.filter((model) => model.providerID === item.providerID)}
              current={props.selected?.providerID === item.providerID ? props.selected.id : undefined}
              onEdit={() => setEditor(item)}
              onRemove={() => remove(item)}
              onUse={props.onUse}
              switching={props.switching}
            />
          ))}
          <Button block size="large" type="dashed" icon={<Plus size={17} />} onClick={() => setEditor("new")}>
            添加连接
          </Button>
        </div>
      )}
    </Modal>
  )
}

function Connection(props: {
  item: ModelApiInfo
  models: ModelInfo[]
  current?: string
  onEdit: () => void
  onRemove: () => void
  onUse: Props["onUse"]
  switching: boolean
}) {
  const [selected, setSelected] = useState<string>()
  const item = props.item
  const model = props.models.find((model) => model.id === (selected ?? props.current)) ?? props.models[0]
  return (
    <section className="connection">
      <div className="connection-title">
        <strong>{item.name}</strong>
        <button className="icon" aria-label="编辑连接" onClick={props.onEdit}>
          <Pencil />
        </button>
        <button className="icon" aria-label="删除连接" onClick={props.onRemove}>
          <Trash2 />
        </button>
      </div>
      <div className="connection-url">{item.baseURL}</div>
      <div className="connection-meta">
        {formats[item.format].name} · {item.models.length ? "手动指定" : "自动获取"} · {props.models.length} 个模型
      </div>
      {model ? (
        <div className="connection-model">
          <Select
            aria-label="连接模型"
            showSearch
            value={model.id}
            options={props.models.map((model) => ({ label: model.id, value: model.id }))}
            onChange={setSelected}
          />
          <Button
            type="primary"
            loading={props.switching}
            onClick={() => props.onUse({ providerID: item.providerID, id: model.id })}
          >
            使用模型
          </Button>
        </div>
      ) : (
        <div className="connection-help">
          {item.models.length
            ? "模型尚不可用，请检查模型 ID 和工作目录配置。"
            : "暂未获取到模型。请检查地址和密钥，或编辑连接，手动填写模型 ID。"}
        </div>
      )}
    </section>
  )
}

function ConnectionForm(props: {
  item?: ModelApiInfo
  api: OpenCodeClient
  saving: boolean
  onSaving: (value: boolean) => void
  onCancel: () => void
  onSaved: () => Promise<void>
}) {
  const item = props.item
  const [format, setFormat] = useState<ModelApiFormat>(item?.format ?? "openai")
  const [address, setAddress] = useState(item?.baseURL ?? "")
  const [error, setError] = useState("")
  const baseURL = address.trim().replace(/\/+$/, "")
  const same = item?.baseURL === baseURL && item.format === format

  async function save(form: FormData) {
    const url = URL.parse(baseURL)
    if (!url || !["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash)
      return setError("请输入完整的 HTTP 或 HTTPS 地址，去掉登录信息、查询参数和锚点。")
    const apiKey = String(form.get("apiKey") ?? "").trim()
    if (!apiKey && !same) return setError("请输入 API Key")
    const models = String(form.get("models") ?? "")
      .split(/[\s,，]+/)
      .filter(Boolean)
    if (models.some((id) => /[?#]/.test(id))) return setError("模型 ID 不能包含 ? 或 #")
    setError("")
    props.onSaving(true)
    await props.api.experimental.credential.model
      .save({
        credentialID: item?.credentialID,
        name: String(form.get("name") ?? "").trim(),
        baseURL,
        apiKey: apiKey || undefined,
        format,
        models,
      })
      .then(props.onSaved)
      .catch((err: Error) => setError(err.message))
      .finally(() => props.onSaving(false))
  }

  return (
    <form
      className="connection-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!props.saving) void save(new FormData(event.currentTarget))
      }}
    >
      <label>
        API 地址
        <Input
          prefix={<Link2 size={16} />}
          size="large"
          autoComplete="off"
          spellCheck={false}
          placeholder={formats[format].example}
          value={address}
          onChange={(event) => setAddress(event.target.value)}
        />
        <small>填写基础地址，保留服务所需的版本路径，例如 {format === "gemini" ? "/v1beta" : "/v1"}。</small>
      </label>
      <label>
        API Key
        <Input.Password
          name="apiKey"
          prefix={<KeyRound size={16} />}
          size="large"
          autoComplete="new-password"
          placeholder={same ? "留空沿用已保存的密钥" : "输入 API Key"}
        />
        <small>
          {item && !same
            ? "更改地址或格式后需重新输入密钥，原会话需重新选择模型。"
            : "密钥保存在后台，所有工作目录共用此连接。"}
        </small>
      </label>
      <fieldset>
        <legend>API 格式</legend>
        <div className="formats">
          {(Object.keys(formats) as ModelApiFormat[]).map((id) => (
            <label key={id}>
              <input type="radio" name="format" value={id} checked={format === id} onChange={() => setFormat(id)} />
              <span>
                {formats[id].name}
                <small>{formats[id].path}</small>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <details open={!!item?.models.length}>
        <summary>
          <ChevronRight size={15} />
          高级设置<small>{item?.models.length ? "手动指定模型" : "默认自动获取模型"}</small>
        </summary>
        <label>
          模型 ID
          <Input name="models" defaultValue={item?.models.join(", ")} placeholder="留空自动获取，多个 ID 用逗号分隔" />
        </label>
        <label>
          连接名称
          <Input
            name="name"
            defaultValue={item && item.name !== new URL(item.baseURL).host ? item.name : ""}
            placeholder="默认使用 API 地址的主机名"
          />
        </label>
      </details>
      {error && <div role="alert">{error}</div>}
      <div className="connection-actions">
        <Button disabled={props.saving} onClick={props.onCancel}>
          取消
        </Button>
        <Button type="primary" htmlType="submit" loading={props.saving}>
          保存连接
        </Button>
      </div>
    </form>
  )
}
