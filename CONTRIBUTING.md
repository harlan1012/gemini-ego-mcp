# Contributing

Use Node.js 24 and pnpm 10.34.10. Run `pnpm install --frozen-lockfile --ignore-scripts` and `pnpm check`. Put regression tests in test/. Use a temporary GEMINI_MCP_HOME and GEMINI_EGO_PARENT for installer checks. Keep tests offline unless explicitly exercising a disposable browser task.

Include OS, Node version, expected behavior, steps to reproduce and sanitized test results. Never attach browser profiles, tokens, private conversations or raw screenshots. See [SECURITY.md](SECURITY.md) for private reports.
