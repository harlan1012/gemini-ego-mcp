# Gemini Web MCP for Ego · Windows v0.2.0

个人预览版，基于 [星野初夏的 Gemini-MCP](https://github.com/hoshinohatsuka/Gemini-MCP) 219a8ed 修改，保留 MIT 许可证。非 Google 或 Ego 官方产品。使用网页账号，受站点规则、页面变化和账号配额影响。原版说明在 README.upstream.md，本版本使用以下步骤。

## 在新电脑上安装

1. 安装 Node.js 24、Ego Lite 和需要的客户端（Orca、Antigravity CLI）。在 Ego 中登录 https://gemini.google.com/app ，验证能打开对话。无需复制 Cookie 或填写 API Key。
2. 从私有仓库 Releases 下载 windows.zip 和 .sha256，使用 PowerShell 的 Get-FileHash 核对 SHA256，解压到空目录。请用带依赖的 ZIP，GitHub 自动生成的 Source code 只含源码。
3. 双击 gemini-ego.cmd。自动安装到当前用户的 %LOCALAPPDATA%\GeminiEgoMCP，检测 agy 和 Orca 的 codex、gemini 两个 Bot。已存在的同名配置原样保留。缺少某个 Bot 时可指定实际目标重试。服务名默认 gemini-web。
4. 重新加载客户端的 MCP 连接，运行下列 status 确认 Ego 已登录。安装后可删除解压目录，保留 ZIP 用于维护。

在解压目录用 PowerShell 执行，按需选择命令。

~~~powershell
.\gemini-ego.cmd doctor
.\gemini-ego.cmd install --hosts=orca,agy --bots=codex,gemini
.\gemini-ego.cmd install --hosts=orca --bots=codex --name=gemini-ego
.\gemini-ego.cmd install --hosts=none
.\gemini-ego.cmd status
.\gemini-ego.cmd update
.\gemini-ego.cmd rollback
.\gemini-ego.cmd uninstall
~~~

- doctor 检查依赖、已登记目标和 7 个工具。status 额外访问网页，登录过期请在 Ego 内操作。找不到 Ego 时将 GEMINI_EGO_EXE 设为完整路径。手工注册使用 node 加参数 %LOCALAPPDATA%\GeminiEgoMCP\start.cjs 的实际绝对路径。
- 升级先解压新版 ZIP，从新版目录运行 update，保留旧版和注册信息。rollback 交换当前版本和上一版本。相同版本重复安装仅补登记。请在没有任务时逐个执行维护操作。卸载请从解压目录运行，移除本安装器登记的所有名称与程序版本，保留 ~/.gemini-mcp 的历史、用户配置与 Ego 登录。若登记内容被手动改动会停止，请先检查客户端。
- 客户端配置采用增量登记，不替换已有同名项。state.json 保存前将前一份登记信息备份到 state.backup.json。state.json 记录本工具创建的条目与版本，用于撤销，不复制整个客户端配置或密钥。不要手改该文件。
- 示例请求“用 gemini_send 的 qa 模式问 Gemini 13 加 17 等于多少”。任务按 job_id 查询或取消。两端在同一用户目录共用两个并发名额。上一条确认提交后至少等 5 秒才启动下一个发送任务，等待回复可并行。跨电脑独立。不同空间共享账号和模型偏好。文件和提示会发给 Gemini，结果留在本机。可用 GEMINI_ALLOWED_ROOTS 限定文件范围。
- 开发环境使用 Node 24 与 pnpm 10.34.10，运行 pnpm install --frozen-lockfile --ignore-scripts、pnpm check 和 pnpm release:windows。详见 docs/ego.md。其他平台、图片生成及所有网页模型的兼容性尚未验收。
