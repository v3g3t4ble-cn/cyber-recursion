# Cyber Recursion · 网络递归

English · [简体中文](README.zh.md)

Cyber Recursion is a general-purpose agent workspace built on [OpenCode](https://github.com/anomalyco/opencode). The React and Ant Design X web client uses the TypeScript SDK to connect to the existing session, execution and permission services.

## Run locally

Install the Bun version specified in `package.json` or newer, then run the following commands from the repository root.

```sh
bun install
bun run dev
```

Open the URL printed in the terminal and enter the service password shown alongside it. If you set `OPENCODE_PASSWORD`, use that password instead. The server binds to loopback by default.

On a trusted personal device, run `bun run dev --local-no-auth` for a temporary preview without a login. This option requires `127.0.0.1`, no configured server password and no additional CORS origins. Other processes on the device can access the workbench. Omit the flag on the next start to restore password verification. Model API keys are unaffected.

To choose a working directory and port, pass both to the same command.

```sh
bun run dev /path/to/workspace --port 4096
```

## Create and switch projects

Open **项目中心**, choose **新建项目**, enter a name and click **创建并进入**. ProjectManager creates a workspace under `<data directory>/projects/<UUID>` on the server. Projects with identical names get separate directories. Renaming a project changes only its display name. To use existing files in place, select **打开已有目录** and enter an absolute path on the server.

Tasks and subagents share the project directory by default. Click the project name in the sidebar to switch projects. Running tasks keep their original directories. Server permissions still govern access outside each workspace.

## Assign and review work

Open a project and choose **新建任务**. Enter a name, objective and optional acceptance criteria, then choose a model. The engineering agent plans, executes and verifies the work in one task, delegating to subagents as needed. Ask for a plan only to discuss options before implementation. Use project permissions to enforce read-only access.

The workbench uses the project's default primary agent. The built-in engineering agent retains the `build` identifier. Existing Plan sessions keep their original permissions. Each task uses a server session. Existing sessions are accessible in the task list.

Switch between list and board views. Open a task to inspect its execution log, background jobs, subtasks, artifacts and file changes. Snapshot comparisons cover the latest user instruction and its execution. **待我处理** collects approvals, forms, paused goals and work awaiting review. When you specify acceptance criteria, confirm the result after each successful execution or send follow-up instructions.

## Continuous goals and schedules

Enable **持续推进目标** to have the model review progress and continue as needed. The server pauses after 50 continuations per stage, three consecutive stalls, a blocker or a server restart. Open the task inspector to see why it paused and resume. You can interrupt current work separately.

Use **自动化** to schedule instructions for an ordinary task at fixed intervals, optionally with an end date. The delivery count tracks instructions sent to the session. Check the task for results. Instructions can arrive during execution. Pausing or deleting the schedule stops future deliveries. Interrupting or archiving a task leaves its schedule in place.

Closing a browser tab leaves admitted work with the running server. Keep the server process alive. Requests that require approval still wait for a decision. To opt into the existing private, session-tree and workspace memory tools, start with `OPENCODE_FLAGS=agent_memory bun run dev`.

## Connect a model

Open **模型配置** in the sidebar. Enter the API base URL including its version path, such as `https://api.openai.com/v1` or `https://generativelanguage.googleapis.com/v1beta`, enter an API key and choose OpenAI Chat Completions, OpenAI Responses, Anthropic Messages or Google Gemini.

Save the connection to discover models. If the gateway has no model listing endpoint, enter comma-separated model IDs under **高级设置** to replace discovery. Select a model and click **使用模型**. The browser remembers the selection per working directory.

The web client, server and CLI use only saved model API connections. Built-in catalogs, environment variables, plugins and legacy `providers` entries no longer add providers. The list is empty until you add a connection. If an existing session's model is unavailable, choose a new model before sending.

The server stores the connection and key in its credential store and shares them across its working directories. Leave the key blank when editing to keep it. Changing the URL or format requires a fresh key and selecting a model again in existing sessions.

## Develop and build

For hot reload, run the backend and Vite in separate terminals.

```sh
bun run packages/cli/src/index.ts serve --port 4096
bun run web:dev
```

Vite proxies `/api/` and `/auth/` to `http://127.0.0.1:4096`. Set `OPENCODE_WEB_SERVER` to use a different target.

Run `bun run web:build` before compiling the CLI. The build embeds `packages/web/dist`. Set `OPENCODE_WEB_DIR` to supply a prebuilt bundle or pass `--skip-web-ui` for a headless CLI.

## Command line

The backend service and non-interactive commands remain available independently of the browser.

```sh
bun run packages/cli/src/index.ts --help
bun run packages/cli/src/index.ts service status
bun run packages/cli/src/index.ts run "Summarize the next steps for this week"
```

Existing OpenCode configuration, data directories and command names are retained. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [MIT license](LICENSE).
