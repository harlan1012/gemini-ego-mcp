#!/usr/bin/env node
import {readFileSync} from "node:fs";

const cmd = process.argv[2];
if (!cmd || cmd === "serve") {
  await import("./dist/src/index.js");
} else if (cmd === "--version" || cmd === "-v") {
  console.log(JSON.parse(readFileSync(new URL("package.json", import.meta.url))).version);
} else if (["setup","update","status","doctor","rollback","uninstall","remove"].includes(cmd)) {
  process.env.GEMINI_EGO_NPM_SETUP = "1";
  if (cmd === "setup") process.argv[2] = "install";
  if (cmd === "remove") process.argv[2] = "uninstall";
  await import("./manage.mjs");
} else {
  if (!["--help","-h","help"].includes(cmd)) process.exitCode = 1;
  console.log(`Gemini Web MCP for Ego
  gemini-ego-mcp                       Start MCP over stdio
  gemini-ego-mcp setup                 Install and register detected clients
  gemini-ego-mcp setup --hosts=orca --bots=codex,gemini
  gemini-ego-mcp setup --hosts=agy --name=gemini-web
  gemini-ego-mcp setup --hosts=none    Print a manual launch path
  gemini-ego-mcp doctor | status       Check local tools | check Ego login
  gemini-ego-mcp update | rollback | uninstall
https://github.com/harlan1012/gemini-ego-mcp`);
}
