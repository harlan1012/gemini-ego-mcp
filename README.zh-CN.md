# Gemini Web MCP for Ego

[English](README.md) · [版本记录](CHANGELOG.md) · [MIT 许可](LICENSE)

在 Orca、Antigravity 等客户端调用 Gemini 网页版。每个任务在独立的 Ego 空间运行，可以提问、传附件、审查 Git 变更、按任务编号续聊。无需 Gemini API Key。项目由社区维护，受网页服务条款和账号额度约束。

## 快速安装

Windows 和 macOS 共用一条命令。先安装 [Node.js 24](https://nodejs.org/) 和 [Ego Lite](https://lite.ego.app/)，在 Ego 打开 [Gemini](https://gemini.google.com/app) 登录，确认终端能运行 `ego-browser skill`。

```sh
npx gemini-ego-mcp@latest setup
```

安装器通过本机的 orca、agy 命令登记 Antigravity 和 Orca 中已有的 codex、gemini Bot。遇到同名配置会保留原项。可在命令末尾追加 `--hosts=orca --bots=mybot`（用实际英文字母、数字、下划线或短横线替换）或 `--hosts=agy`。其他客户端见 [标准配置](README.md#any-stdio-client)。

重新加载 MCP 后，告诉助手「调用 gemini_status 检查登录，再让 Gemini 比较 SQLite 和 JSON 作为本地存储的优缺点」。成功时浏览器应为 Ego，logged_in 为 true。

## 更新、诊断与卸载

把上面命令末尾的 setup 换成对应操作。升级已有安装可运行 `npx gemini-ego-mcp@latest update`。查看 [npm 上的版本](https://www.npmjs.com/package/gemini-ego-mcp)。

| 操作 | 说明 |
|---|---|
| doctor | 本地检测依赖和 7 个工具 |
| status | 检查 Ego 登录 |
| update | 更新已有安装 |
| rollback | 回到上个版本 |
| uninstall | 移除本安装器管理的版本和登记，保留历史与登录 |

若遇 COMPOSER_BUSY，请在 Ego 检查未发送的草稿。两个并发任务共享同一用户目录，前一条确认提交后至少等 5 秒才启动下一发送任务。不同电脑独立计时。请用 job_id 查结果或取消任务，用 continue_job_id 续聊。

## 数据与限制

文件和提示会发给 Gemini，任务记录位于 ~/.gemini-mcp。可用 GEMINI_ALLOWED_ROOTS 限定读取目录。请勿上传密钥、私人记录和未经授权的代码。不同空间共享账号额度和部分网页设置。[安全说明](SECURITY.md)

Windows 已验证真实登录和问答。macOS 已验证安装和 MCP 握手，仍需验证真实网页登录。图片生成未完整验收。详见 [驱动说明](docs/ego.md) 和 [上游署名](NOTICE)。
