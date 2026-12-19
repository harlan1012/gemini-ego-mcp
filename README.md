# Gemini Web MCP for Ego · v0.2.1

私有预览版，基于 [星野初夏的 Gemini-MCP](https://github.com/hoshinohatsuka/Gemini-MCP) 219a8ed 修改，保留 MIT 许可证。非官方产品。使用网页账号，受站点规则、网页变化和账号配额影响。

## Windows / macOS 安装与更新

准备 Node.js 24、GitHub CLI、系统 tar 和 Ego Lite。在 Ego 首次设置并登录 Gemini。在终端执行 gh auth login，使用有本仓库读取权的账号。先安装需要的客户端并确保 orca 或 agy 命令可用。

PowerShell 和 macOS 终端使用相同命令，仅在信任本私有仓库代码时运行。

~~~sh
gh api repos/harlan1012/gemini-ego-mcp/contents/install.cjs -H "Accept: application/vnd.github.raw+json" | node
~~~

首次运行自动登记可用的 Antigravity CLI 及 Orca 中已有的 codex、gemini Bot。已安装时再次执行会更新到最近发布的兼容版本（含预览版），保留登记和历史。同版只检查 MCP 握手。只更新本安装器管理的服务，手工登记的同名项会保留并提示冲突。升级后请重新加载 MCP 连接。暂未提供 Linux 浏览器支持保证。

## 管理

在上面命令末尾的 node 后追加以下参数，保留空格和短横线。

| 参数 | 用途 |
|---|---|
| - status | 用临时 Ego 空间检查登录 |
| - doctor | 本地检查 7 个工具与登记 |
| - install --hosts=orca,agy --bots=codex,gemini | 补登记或指定目标 |
| - install --hosts=orca --bots=codex --name=gemini-ego | 指定新服务名 |
| - install --hosts=none | 仅安装并输出手工登记路径 |
| - rollback | 回退到上一安装版本 |
| - uninstall | 卸载本安装器管理的版本和登记，保留历史及登录 |

脚本下载私有 Release 的通用 tar.gz，校验 GitHub SHA256 和包版本后调用管理程序。手工解压后可运行 node manage.mjs sync。Windows 默认目录为 %LOCALAPPDATA%/GeminiEgoMCP，macOS 为 ~/Library/Application Support/GeminiEgoMCP。state.backup.json 记录上一次登记状态。请在没有任务时逐次维护。自定义 Ego 路径可设置 GEMINI_EGO_EXE，客户端也要能看到此变量。

默认同一用户运行目录共用两个名额，上一次确认提交后至少等 5 秒再启动下一条。跨设备独立。模型选择和账号配额可能共享。文件和提示会送给 Gemini，任务历史保存在 ~/.gemini-mcp。不要上传敏感信息。用 job_id 查询结果、取消或续聊。

构建使用 Node 24 和 pnpm 10.34.10。运行 pnpm install --frozen-lockfile --ignore-scripts、pnpm check 和 pnpm release:windows，后者在 Windows 构建两平台共用的归档。原项目说明见 README.upstream.md，Ego 驱动说明见 docs/ego.md。
