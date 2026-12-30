# Cyber Recursion 的 Agent 记忆

Agent 可以保存一条短记忆，在上下文压缩、服务重启或交接工作后按需取回。记忆保存在运行 Core 的 SQLite 数据库中。读写使用现有工具调用和权限机制，不会因为写入而唤醒其他 Agent。

## 启用与试用

在运行这版 Core 的服务端配置中合并以下设置，或用 `OPENCODE_FLAGS=agent_memory` 启动服务。此功能默认关闭，`OPENCODE_FLAGS=all` 也不会启用。关闭后已有数据仍然保留。

```json
{
  "experimental": {
    "agent_memory": true
  }
}
```

在支持工具调用的会话中试用以下指令。

> 请让一个 general 子 Agent 在 network 范围保存一条记忆，键为 handoff，内容为「候选方案已缩小到 A 和 C，下一步比较费用」。等它完成后，你用 recall 读取 handoff 并告诉我最后是谁写的。

## 选择共享范围

| scope | 有相应工具权限的读取者和写入者 | 保留期限 |
| --- | --- | --- |
| `private`（默认） | 同一会话中的同一 Agent 角色 | 删除该会话时清理 |
| `network` | 同一个根会话及其所有层级的子会话，包括兄弟节点 | 删除根会话时清理，子会话结束后仍可用 |
| `workspace` | 项目 ID、工作区 ID、会话目录三者均匹配的会话 | 独立于会话，保留到显式删除 |

会话移动时，私有和网络记忆随会话关系保留，工作区记忆按新位置查询。普通分叉创建独立的根会话。跨根会话交接工作时可显式选择 `workspace`。

这些范围约束记忆工具的访问。工具输入和输出仍会出现在会话历史中，分叉也可能复制历史。避免保存密钥和敏感数据。读到的记忆可能已过时，需要结合当前指令和事实重新判断。

## 读写协议

1. 使用 `opencode_memory_remember` 新建。每个范围内的 `key` 唯一，最长 128 个字符。正文 `content` 最长 2,048 个字符。可选分类 `kind` 最长 48 个字符，默认 `note`。
2. 使用 `opencode_memory_recall` 查询。支持精确的 `key`、`kind` 及匹配键或正文的字面子串 `query`（ASCII 忽略大小写）。按更新时间倒序返回，默认 5 条，每页最多 10 条。将返回的 `next` 作为下一次的 `offset`，直到 `next` 为 `null`。
3. 修改时把读到的 `version` 连同 `scope`、`key` 和完整的新正文传给 `opencode_memory_remember`。省略分类会保留原值。版本冲突时重新读取，再决定如何处理其他 Agent 的修改。
4. 使用 `opencode_memory_forget` 并传入 `scope`、`key` 和当前 `version` 删除记忆。删除不影响历史工具记录。

每条记忆保留当前内容、创建和更新时间、最近一次写入的 Agent、会话 ID 和消息 ID。版本用于并发写入校验，记忆表只保留当前值。下例是子 Agent 写入、父 Agent 检索时分别传入的工具参数。

```json
{
  "scope": "network",
  "key": "handoff",
  "kind": "decision",
  "content": "候选方案已缩小到 A 和 C，下一步比较费用。"
}
```

```json
{ "scope": "network", "query": "候选方案" }
```

三项工具分别使用同名权限动作，资源为选定的范围。Plan 默认禁止写入和删除，`/btw` 侧线程禁止这两项操作。记忆按需读取，服务不会自动把记忆正文加入每次模型请求。
