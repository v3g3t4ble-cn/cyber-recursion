import { XProvider } from "@ant-design/x"
import zhCN from "@ant-design/x/es/locale/zh_CN"
import { OpenCode, withMediaRefs } from "@opencode/client"
import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { App, Button, Input, Spin, theme } from "antd"
import { ArrowRight, KeyRound, Moon, Sun } from "lucide-react"
import { lazy, Suspense, useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { Brand, Orbit } from "./art"
import "./style.css"

const Workspace = lazy(() => import("./workspace"))
const fragment = new URLSearchParams(location.hash.slice(1))
const pair = fragment.get("pair")
const credential = fragment.get("token") ?? sessionStorage.getItem("credential") ?? ""
if (pair || fragment.has("token")) history.replaceState(null, "", location.pathname + location.search)

function client(password: string) {
  const bytes = new TextEncoder().encode("opencode:" + password)
  return OpenCode.make({
    baseUrl: location.origin,
    headers: {
      Accept: "application/json",
      ...(password && { Authorization: "Basic " + btoa(String.fromCharCode(...bytes)) }),
    },
  })
}

async function connect(password: string, code?: string | null) {
  const token = code ? (await client("").server.connect({ code })).token : password
  const api = client(token)
  const info = await api.location.get()
  sessionStorage.setItem("credential", token)
  return { api: withMediaRefs(api), directory: info.directory }
}

function Connection(props: { dark: boolean; toggle: () => void }) {
  const [connection, setConnection] = useState<Awaited<ReturnType<typeof connect>>>()
  const [pending, setPending] = useState(true)
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const app = App.useApp()
  const [cache] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, retry: false, gcTime: 60_000 } },
        queryCache: new QueryCache({
          onError: (err) => {
            if (err.name === "UnauthorizedError") return disconnect("连接已过期，请重新输入密码")
            app.message.error({ key: "service", content: err.message })
          },
        }),
      }),
  )

  function disconnect(reason = "") {
    sessionStorage.removeItem("credential")
    cache.clear()
    setConnection(undefined)
    setError(reason)
  }

  function login(value: string, code?: string | null) {
    setPending(true)
    setError("")
    connect(value, code)
      .then((data) => {
        setConnection(data)
        setPassword("")
      })
      .catch((err: Error) => {
        if (code) return setError("配对链接不可用，请输入服务密码")
        if (err.name === "UnauthorizedError") return setError(value ? "密码无效，请重新输入" : "")
        setError("无法连接服务，请检查后台是否已启动")
      })
      .finally(() => setPending(false))
  }

  useEffect(() => login(credential, pair), [])

  if (connection)
    return (
      <QueryClientProvider client={cache}>
        <Suspense
          fallback={
            <div className="center">
              <Spin size="large" />
            </div>
          }
        >
          <Workspace {...connection} {...props} disconnect={() => disconnect()} />
        </Suspense>
      </QueryClientProvider>
    )

  return (
    <main className="login">
      <header>
        <Brand />
        <button className="icon" aria-label="切换主题" onClick={props.toggle}>
          {props.dark ? <Sun /> : <Moon />}
        </button>
      </header>
      <section>
        <Orbit />
        <h1>连接到网络递归</h1>
        <p>输入启动终端中显示的服务密码</p>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            login(password)
          }}
        >
          <Input.Password
            autoFocus
            autoComplete="current-password"
            prefix={<KeyRound size={17} />}
            size="large"
            placeholder="服务密码"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          {error && <div role="alert">{error}</div>}
          <Button type="primary" size="large" htmlType="submit" loading={pending} block>
            连接工作台 <ArrowRight size={17} />
          </Button>
        </form>
      </section>
      <div className="address">{location.host}</div>
    </main>
  )
}

function Root() {
  const [dark, setDark] = useState(() => localStorage.getItem("theme") === "dark")
  document.documentElement.dataset.theme = dark ? "dark" : "light"
  return (
    <XProvider
      locale={zhCN}
      theme={{
        algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: { colorPrimary: "#3565f6", borderRadius: 10, fontFamily: "inherit" },
      }}
    >
      <App>
        <Connection
          dark={dark}
          toggle={() => {
            localStorage.setItem("theme", dark ? "light" : "dark")
            setDark(!dark)
          }}
        />
      </App>
    </XProvider>
  )
}

createRoot(document.getElementById("root")!).render(<Root />)
