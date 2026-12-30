import type { FormField, FormInfo, OpenCodeClient, PermissionRequest, SessionFormReplyInput } from "@opencode/client"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { App, Button, Checkbox, Form, Input, InputNumber, Select, Space } from "antd"
import { ShieldQuestion } from "lucide-react"

type Props = { api: OpenCodeClient; sessionID: string }

export function Requests(props: Props) {
  const cache = useQueryClient()
  const app = App.useApp()
  const sessionID = props.sessionID
  const requests = useQuery({
    queryKey: ["requests", sessionID],
    queryFn: ({ signal }) =>
      Promise.all([
        props.api.permission.list({ sessionID }, { signal }),
        props.api.session.form.list({ sessionID }, { signal }),
      ]),
  })
  const reply = useMutation({
    mutationFn: (send: () => Promise<void>) => send(),
    onSuccess: () =>
      Promise.all([
        cache.invalidateQueries({ queryKey: ["requests", sessionID] }),
        cache.invalidateQueries({ queryKey: ["pending"] }),
      ]),
    onError: (error) => app.message.error(error.message),
  })
  const permission = requests.data?.[0][0]
  const form = requests.data?.[1][0]
  if (permission)
    return (
      <Approval
        key={permission.id}
        request={permission}
        disabled={reply.isPending}
        respond={(decision) =>
          reply.mutate(() => props.api.permission.reply({ sessionID, requestID: permission.id, decision }))
        }
      />
    )
  if (!form) return null
  return (
    <Question
      key={form.id}
      form={form}
      disabled={reply.isPending}
      respond={(answer) =>
        reply.mutate(() =>
          answer
            ? props.api.session.form.reply({ sessionID, formID: form.id, answer })
            : props.api.session.form.cancel({ sessionID, formID: form.id }),
        )
      }
    />
  )
}

function Approval(props: {
  request: PermissionRequest
  disabled: boolean
  respond: (decision: "once" | "always" | "reject") => void
}) {
  return (
    <section className="request">
      <strong>
        <ShieldQuestion size={18} /> 请求权限 · {props.request.action}
      </strong>
      <p>{props.request.message}</p>
      <pre>{props.request.resources.join("\n")}</pre>
      <Space wrap>
        <Button disabled={props.disabled} onClick={() => props.respond("reject")}>
          拒绝
        </Button>
        {!!props.request.save?.length && (
          <Button disabled={props.disabled} onClick={() => props.respond("always")}>
            始终允许
          </Button>
        )}
        <Button type="primary" disabled={props.disabled} onClick={() => props.respond("once")}>
          允许一次
        </Button>
      </Space>
    </section>
  )
}

function Question(props: {
  form: FormInfo
  disabled: boolean
  respond: (answer?: SessionFormReplyInput["answer"]) => void
}) {
  const [form] = Form.useForm()
  const values = Form.useWatch([], form)
  return (
    <section className="request">
      <h3>{props.form.title}</h3>
      <Form layout="vertical" form={form} onFinish={props.respond} disabled={props.disabled}>
        {props.form.fields.map((field) => {
          if (field.type === "external")
            return (
              /^https?:\/\//i.test(field.url) && (
                <p key={field.key}>
                  <a href={field.url} target="_blank" rel="noreferrer">
                    {field.title || field.url}
                  </a>
                </p>
              )
            )
          if (field.hidden || field.when?.some((rule) => (values?.[rule.key] === rule.value) !== (rule.op === "eq")))
            return null
          return (
            <Form.Item
              key={field.key}
              name={field.key}
              label={field.title || field.key}
              extra={field.description}
              initialValue={field.default ?? (field.type === "boolean" ? false : undefined)}
              preserve={false}
              rules={[{ required: field.required, message: "此项为必填项" }]}
              valuePropName={field.type === "boolean" ? "checked" : "value"}
            >
              {control(field)}
            </Form.Item>
          )
        })}
        <Space>
          <Button onClick={() => props.respond()}>取消</Button>
          <Button htmlType="submit" type="primary">
            提交
          </Button>
        </Space>
      </Form>
    </section>
  )
}

function control(field: Exclude<FormField, { type: "external" }>) {
  if (field.type === "boolean") return <Checkbox />
  if (field.type === "multiselect") return <Select mode={field.custom ? "tags" : "multiple"} options={field.options} />
  if (field.type === "string") {
    if (field.options && !field.custom) return <Select options={field.options} />
    return <Input.TextArea autoSize placeholder={field.placeholder} maxLength={field.maxLength} />
  }
  return (
    <InputNumber
      precision={field.type === "integer" ? 0 : undefined}
      min={Number(field.minimum ?? -Infinity)}
      max={Number(field.maximum ?? Infinity)}
    />
  )
}
