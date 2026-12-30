# 网络递归 · Cyber Recursion

[English](README.md) · 简体中文

网络递归是基于 [OpenCode](https://github.com/anomalyco/opencode) 的工程 Agent 工作台。按项目分派任务、跟踪执行、核对交付物。Web 客户端使用 React、Ant Design X 和仓库自带的 TypeScript 客户端，执行、权限与持久化由后台负责。

## 本地启动

使用根目录 `package.json` 所指定版本或更新的 Bun。

```sh
bun install
bun run dev
```

打开终端打印的地址，在页面输入同一终端显示的服务密码。设置过 `OPENCODE_PASSWORD` 时，直接输入该密码。默认仅监听本机回环地址。

在可信的个人设备上临时免登录预览，可运行 `bun run dev --local-no-auth`。此开关仅支持 `127.0.0.1`，不能同时设置服务密码或额外的跨域来源。同一设备上的其他进程也能访问工作台。下次启动时去掉该开关即可恢复密码验证。模型 API Key 保持不变。

也可以在启动时指定工作目录和端口。

```sh
bun run dev /path/to/workspace --port 4096
```

## 创建和切换项目

在「项目中心」选择「新建项目」，填写名称后点击「创建并进入」。ProjectManager 会在后台设备的 `<数据目录>/projects/<UUID>` 下创建工作空间。同名项目各有独立目录，重命名只修改显示名称。已有文件可以通过「打开已有目录」直接使用，填写后台设备上的绝对路径即可，文件会保留在原处。

项目内的任务和子 Agent 默认共用该目录。点击左上角的项目名可以切换项目，正在执行的任务会继续使用原目录。目录划分用于组织文件，跨目录访问仍由后台权限控制。

## 在工作台分派任务

1. 进入项目后，打开「新建任务」。填写名称、目标和可选的验收标准，选定模型，也可添加附件。工程 Agent 会在同一任务里规划、执行和验证，按需调用子 Agent。只想讨论方案时，在目标中写明「只给方案，先不修改」。每个任务沿用一个后台会话，原有会话可从任务列表进入。
2. 在「任务总览」切换列表或看板。任务详情可查看执行日志、后台作业、子任务、任务产物和文件变更。快照对比只覆盖最近一条用户指令所在的执行轮次。项目文件可只读预览和下载。
3. 从「待我处理」进入权限申请、表单、已暂停目标或待验收任务。填写了验收标准时，成功执行后仍要人工确认。补充指令再次执行后，需重新验收。

工作台只使用项目的默认主 Agent。内置工程 Agent 沿用 `build` 标识，已有 Plan 任务保留原规划权限。指令里的「只给方案」用于说明任务范围，需要强制限制写入时请配置项目权限。

## 持续推进与定时计划

- 新建任务时开启「持续推进目标」，后台会调用模型复核结果并决定是否继续。每阶段最多续推 50 次，连续 3 次无进展、遇到阻塞或服务重启会暂停。在任务信息中查看原因并恢复。暂停自动续推后，仍可单独停止当前执行。
- 在「自动化」中为普通任务设置固定间隔和可选的截止时间。计划向原任务投递指令，投递记录和执行结果分开显示。执行中仍可收到下一条指令。停止执行、归档任务都不会取消计划，请单独暂停或删除计划。
- 关闭浏览器后后台仍可工作，权限请求仍需确认。当前本地启动方式无法保证进程中断后恢复执行。面向数月或数年任务的恢复与预算设计见[长期运行方案](specs/cyber-recursion/long-running.md)。
- 使用 `OPENCODE_FLAGS=agent_memory bun run dev` 启用[共享记忆](specs/cyber-recursion/memory.md)。Agent 按需读写私有、会话树、工作区三个范围的记录。

## 接入模型

打开侧栏的「模型配置」，填写 **API 地址** 和 **API Key**，选择 **API 格式**。支持 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages 和 Google Gemini。地址要包含服务所需的版本路径，例如 `https://api.openai.com/v1` 或 `https://generativelanguage.googleapis.com/v1beta`。

保存后，后台会自动获取模型列表。如果网关没有提供列表接口，在「高级设置」里填写模型 ID，多个 ID 用逗号分隔。手填会替代自动获取。选好模型后点击「使用模型」，浏览器会记住该工作目录的选择。

Web、后台和 CLI 只使用在「模型配置」中保存的 API 连接。内置目录、环境变量、插件和旧版 `providers` 配置不会添加其他供应商。未添加连接时模型列表为空。旧会话使用的模型已不可用时，请在发送前重新选择模型。

连接和密钥存入后台的凭据库，供该后台的所有工作目录共用。编辑时留空可沿用原密钥。更换地址或格式需要重新输入密钥，并为原会话重新选择模型。

## 开发与构建

使用热更新时，在两个终端中分别启动后台与 Vite。

```sh
bun run packages/cli/src/index.ts serve --port 4096
bun run web:dev
```

Vite 默认将 `/api/` 和 `/auth/` 代理到 `http://127.0.0.1:4096`。可通过 `OPENCODE_WEB_SERVER` 设置其他后台地址。

运行 `bun run web:build` 生成 `packages/web/dist`。CLI 构建时会嵌入该目录，也可以设置 `OPENCODE_WEB_DIR` 使用已有产物，或传入 `--skip-web-ui` 仅构建命令行和后台。

## 非交互 CLI

后台服务和脚本入口仍可独立使用。

```sh
bun run packages/cli/src/index.ts --help
bun run packages/cli/src/index.ts service status
bun run packages/cli/src/index.ts run "整理本周的行动计划"
```

原项目使用 [MIT 许可证](LICENSE)。已有配置、数据目录和命令名沿用 OpenCode 约定。
