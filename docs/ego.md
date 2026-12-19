# Gemini-MCP 本机 Ego 版

本分支默认以本机 `ego-browser nodejs` 为驱动。要求 Node 24、已安装 Ego Lite（实测 0.6.5.39，技能指南 2.3.1）和一个能访问 Gemini 网页的 Ego 登录环境。使用 `ego-browser skill` 核对当前版本的 TaskSpace API。

## 工作方式

- MCP 仍通过 stdio 暴露原有 7 个工具。直接调用 `gemini_send`，不需要预先 `gemini_open`。普通提问显式传 `intent: "qa"`，沿用网页所选模型。指定模型用网页显示的名称，例如「氦」。模型、偏好、Cookie、登录与用量在同一浏览器账号中可能共享。
- 每次发送创建唯一 TaskSpace，只操作这个任务的 p1。所有正常退出路径都在新一轮仅回收仍归 Agent 所有的对应空间。人机验证或登录时交给用户。不会去找当前用户页面，`reuse_current` 会被拒绝。
- 同一 MCP 运行目录共用两个名额。独立对话可重叠，默认启动至少相隔 5 秒。等上一请求确认提交、开始接收回复后才打开下一发送页，避免网页同步未发送草稿。不同客户端按共享文件锁协调。单进程分别限制 3 个在途任务与每小时 30 次提交，实际网页额度由 Google 决定。状态探测也短暂借用一个名额。显式继续同一条对话时上锁，冲突会返回 COMPOSER_BUSY。
- 长任务设置 `wait_seconds: 0`，保存返回的 `job_id`，保持调用方运行，随后用 `gemini_result` 查询，或用 `gemini_cancel` 取消。跨客户端续聊请传 `continue_job_id` 或准确的 `conversation_url`。关闭客户端可能中断在途任务，进程强杀后请检查残留空间。不要靠“最近一条”选择并发任务。
- 登录过期在 Ego 中处理，不复制 Chrome 登录信息。工具不需要 Gemini API 密钥。注意网页自动化受站点规则、界面变化和账号配额约束。不要上传敏感文件。本地提示、附件清单及回答保存在 `~/.gemini-mcp/runs`。手动设置 `GEMINI_ALLOWED_ROOTS` 可限制读取目录。
- `gemini_status` 关注 `browser`、`logged_in`、`window_or_page_ready`。Ego 模式的 `cdp_reachable: false` 是预期值。需要诊断时可显式调用 `gemini_inspect_ui`。

## 构建和回退

在本仓库中运行 `pnpm install --frozen-lockfile --ignore-scripts`、`pnpm check`。客户端以 Node 启动 `dist/src/index.js`。覆盖 Ego 命令可设置 `GEMINI_EGO_EXE`。仅显式设置 `GEMINI_DRIVER=cdp` 时使用原 Chrome 驱动。已有上游安装也可直接恢复为原先启动路径。
