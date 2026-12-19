# Gemini Web MCP for Ego

[简体中文](README.zh-CN.md) · [Releases](https://github.com/harlan1012/gemini-ego-mcp/releases) · [Security](SECURITY.md) · [MIT](LICENSE)

Ask Gemini from your editor using your signed-in [Ego Lite](https://lite.ego.app/) browser. Each request gets a dedicated task space. Your agent can send files, review a Git diff, or follow up in a specific Gemini conversation. No Gemini API key or Chrome debugging port is required.

**Windows and macOS · Node.js 24+ · Local stdio**
Independent community project. Gemini Web usage limits and account policies apply.

## Quick start

1. Install [Node.js 24](https://nodejs.org/) and Ego Lite. Open [Gemini](https://gemini.google.com/app) inside Ego and sign in. Make sure `ego-browser skill` works.
2. Choose automatic setup or a manual MCP configuration below. Use only one method per client.
3. Reload the client's MCP connections. Ask it to call `gemini_status`. Look for `browser: Ego` and `logged_in: true`.

### Orca and Antigravity

The GitHub build works without a GitHub login. Run this in PowerShell or Terminal.

```sh
npx -y https://github.com/harlan1012/gemini-ego-mcp/releases/download/v0.3.0/gemini-ego-mcp-0.3.0.tgz setup
```

Setup installs a persistent local runtime, detects the `orca` and `agy` CLIs and registers `gemini-web` for existing Orca bots named `codex` or `gemini` and for Antigravity. It leaves conflicting registrations untouched. Add `--hosts=orca --bots=mybot` or `--hosts=agy` to select a client. Add `--name=gemini-ego` to use a different name.

### Any stdio client

Add this entry to your MCP configuration. The command starts the server directly. No browser window needs to be selected.

```json
{
  "mcpServers": {
    "gemini-web": {
      "command": "npx",
      "args": ["-y", "https://github.com/harlan1012/gemini-ego-mcp/releases/download/v0.3.0/gemini-ego-mcp-0.3.0.tgz"]
    }
  }
}
```

If your Windows client cannot launch npx, use `cmd` as the command and prepend `"/c", "npx"` to the arguments. For clients with a restricted PATH, use absolute paths or set `GEMINI_EGO_EXE` to the Ego CLI executable.

## Try it

> Ask Gemini to compare SQLite and JSON for a local task list. Keep the job ID. Then ask it how it would handle two writers.

The first tool call can return immediately:

```json
{"intent":"qa","prompt":"Compare SQLite and JSON for a local task list.","wait_seconds":0}
```

Pass the returned `job_id` to `gemini_result`. For a follow-up use `gemini_send` with `continue_job_id`. A pending job is still running. Keep the client open and poll instead of submitting it again.

| Tool | Purpose |
| --- | --- |
| `gemini_send` | Send a prompt, optional files or Git context. Continue by job ID or conversation URL. |
| `gemini_result` | Fetch progress or the final Markdown response. |
| `gemini_cancel` | Stop a queued or active job. |
| `gemini_prepare_context` | Preview selected files and the prompt locally before sending. |
| `gemini_status` | Check Ego login and queue state. |
| `gemini_open` | Check web access and hand off sign-in if needed. |
| `gemini_inspect_ui` | Save local UI diagnostics including a screenshot. Treat them as private. |

## Updates and troubleshooting

Replace `setup` in the quick-start command with a command below. To upgrade a managed install, use the newer release URL with `update`. For a manual configuration, update the pinned URL in the client.

| Command | Action |
| --- | --- |
| `doctor` | Check the installation and list the tool count without sending a prompt. |
| `status` | Check the signed-in browser. |
| `rollback` | Restore the previous managed version. |
| `uninstall` | Remove managed registrations and versions. Keep user history and sign-in. |

- **Draft detected** — Gemini may sync drafts between pages. Check your unsent text in Ego. The driver refuses to overwrite it.
- **Concurrency** — Two jobs share a local runtime directory. After a confirmed submission, the next send waits at least five seconds. A conversation accepts one writer at a time. Devices coordinate independently.
- **Privacy** — Jobs share an account, quota and some preferences. Prompts and attachments go to Gemini. Local records live under `~/.gemini-mcp`. Limit file access with `GEMINI_ALLOWED_ROOTS`. See [security guidance](SECURITY.md).
- **Compatibility** — Windows has been tested with a signed-in browser. macOS installation and the MCP handshake have been tested in CI. Live macOS Gemini access and image generation remain unverified. Web UI changes can break automation.

## Development

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm check
node cli.mjs --help
npm pack
```

See [contributing](CONTRIBUTING.md), [driver details](docs/ego.md) and [changes](CHANGELOG.md). Derived from [Gemini-MCP](https://github.com/hoshinohatsuka/Gemini-MCP) by 星野初夏. Includes code adapted from [cospan](https://github.com/keli-wen/cospan). See [NOTICE](NOTICE).
