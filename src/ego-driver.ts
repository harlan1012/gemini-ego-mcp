import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import type {
  BrowserDriver,
  ExecuteSendHooks,
  ExecuteSendOutcome,
  ExecuteSendRequest,
  ReadConversationResult,
} from "./driver.js";
import type { Command, Frame } from "./ego-worker.js";
import { EGO_CAPACITY, withEgoSlot } from "./ego-slots.js";
import { acquireStartupGate } from "./startup-gate.js";
import { AppConfig, InspectReport, Logger, McpToolError, StatusReport } from "./types.js";

function egoBinary() {
  const bundled = path.join(
    os.homedir(),
    ".local",
    "share",
    "ego",
    "active_version_dir",
    process.platform === "win32" ? "ego-browser.exe" : "ego-browser"
  );
  return (
    process.env.GEMINI_EGO_EXE ||
    [bundled, path.join(os.homedir(), ".local/bin/ego-browser"), "/opt/homebrew/bin/ego-browser", "/usr/local/bin/ego-browser"].find(p => fs.existsSync(p)) || "ego-browser"
  );
}

// The CLI buffers console output until a round finishes. Use a private event
// file for progress and long Markdown replies, never argv or a shared port.
async function withFrames<T>(file: string, handle: (frame: Frame) => void, run: () => Promise<T>) {
  const fd = fs.openSync(file, "wx+", 0o600);
  const decoder = new StringDecoder("utf8");
  const block = Buffer.alloc(64 * 1024);
  let buffer = "";
  let failure: unknown;
  const poll = () => {
    try {
      let size;
      while ((size = fs.readSync(fd, block, 0, block.length, null)) > 0) {
        buffer += decoder.write(block.subarray(0, size));
        let end;
        while ((end = buffer.indexOf("\n")) !== -1) {
          const row = buffer.slice(0, end);
          buffer = buffer.slice(end + 1);
          handle(JSON.parse(row));
        }
      }
    } catch (e) {
      failure = e;
    }
  };
  const timer = setInterval(poll, 300);
  try {
    const value = await run();
    poll();
    if (failure) throw failure;
    return value;
  } finally {
    clearInterval(timer);
    fs.closeSync(fd);
    fs.rmSync(file, { force: true });
  }
}

function invoke(script: string, timeout: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(egoBinary(), ["nodejs"], { windowsHide: true, stdio: "pipe", signal });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Ego worker timed out"));
    }, timeout);
    child.stdout.resume();
    child.stderr.resume();
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else
        reject(
          new Error("ego-browser exited " + code + ". Check your local ego-browser skill installation.")
        );
    });
    child.stdin.on("error", () => {
      /* spawn or close reports the underlying error */
    });
    child.stdin.end(script, "utf8");
  });
}

export function cleanupScript(name: string) {
  return `const name=${JSON.stringify(name)};
const own=(await listTaskSpaces()).find(s=>s.name===name);
if(own?.ownership==="agent"){
  const t=await useTaskSpace(name);
  await t.finish({keep:[]});
}`;
}

export class EgoDriver implements BrowserDriver {
  readonly kind = "ego";
  readonly concurrency = EGO_CAPACITY;
  private readonly abort = new AbortController();
  private readonly pending = new Set<Promise<unknown>>();
  constructor(
    private config: AppConfig,
    private logger: Logger
  ) {
    fs.mkdirSync(path.join(config.homeDir, "locks"), { recursive: true });
  }

  async close() {
    this.abort.abort();
    await Promise.allSettled([...this.pending]);
  }

  private async dispatch<T>(command: Command, hooks?: ExecuteSendHooks): Promise<T> {
    this.abort.signal.throwIfAborted();
    const round = withEgoSlot(
      {
        config: this.config,
        signal: this.abort.signal,
        sending: command.kind === "send",
        guardDraft: true,
        isCanceled: hooks?.isCanceled,
      },
      (submitted) => this.invoke<T>(command, hooks && {
        ...hooks,
        onProgress(event) {
          if (event.kind === "phase" && event.phase === "streaming") submitted();
          hooks.onProgress?.(event);
        },
      })
    );
    this.pending.add(round);
    try {
      return await round;
    } finally {
      this.pending.delete(round);
    }
  }

  private async invoke<T>(command: Command, hooks?: ExecuteSendHooks): Promise<T> {
    const token = randomUUID();
    const spaceName =
      "Gemini MCP " +
      (command.kind === "send" ? command.req.jobId : command.kind) +
      " " +
      token.slice(0, 8);
    const events = path.join(this.config.homeDir, "locks", "ego-" + token + ".jsonl");
    const moduleUrl = new URL("./ego-worker.js", import.meta.url).href;
    const payload = Buffer.from(
      JSON.stringify({ command, config: this.config, spaceName, events })
    ).toString("base64");
    const script = `const {work}=await import(${JSON.stringify(moduleUrl)});
await work(createTaskSpace,JSON.parse(Buffer.from("${payload}","base64").toString("utf8")));`;
    let result: T | undefined;
    let error: McpToolError | undefined;
    try {
      const timeout =
        command.kind === "send" ? this.config.limits.responseTimeoutSeconds * 1000 + 115000 : 60000;
      await withFrames(
        events,
        (msg) => {
          if (msg.kind === "progress") hooks?.onProgress?.(msg.data);
          else if (msg.kind === "url") hooks?.onConversationUrl(msg.data);
          else if (msg.kind === "error")
            error = new McpToolError(msg.data.code, msg.data.message, msg.data);
          else if (msg.kind === "result") result = msg.data as T;
        },
        () => invoke(script, timeout, this.abort.signal)
      );
      if (error) throw error;
      if (!result) throw new McpToolError("EXTRACTION_FAILED", "Ego produced no result frame.");
      return result;
    } finally {
      await invoke(cleanupScript(spaceName), 15000).catch((err) => {
        this.logger.warn("Ego cleanup failed", { spaceName, error: String(err) });
      });
    }
  }

  getStatus() {
    return this.dispatch<StatusReport>({ kind: "status" });
  }
  inspectUi(probeDir: string) {
    return this.dispatch<InspectReport>({ kind: "inspect", probeDir });
  }
  readConversation(url: string, thinking: boolean) {
    return this.dispatch<ReadConversationResult>({ kind: "read", url, thinking });
  }
  async executeSend(req: ExecuteSendRequest, hooks: ExecuteSendHooks): Promise<ExecuteSendOutcome> {
    if (req.reuseCurrent)
      throw new McpToolError(
        "INVALID_INPUT",
        "Ego never targets your current page. Use continue_job_id or conversation_url."
      );
    let lock;
    if (req.conversationUrl) {
      const id = new URL(req.conversationUrl).pathname.split("/").filter(Boolean).at(-1)!;
      lock = await acquireStartupGate({
        lockRoot: path.join(this.config.homeDir, "locks"),
        key: "ego-" + createHash("sha256").update(id).digest("hex"),
        waitTimeoutMs: 100,
        holdTimeoutMs:
          this.config.limits.responseTimeoutSeconds * 2000 +
          320000 +
          this.config.limits.minIntervalSeconds * 4000,
      });
      if (!lock.acquired)
        throw new McpToolError("COMPOSER_BUSY", "Another job is using this Gemini thread.");
    }
    try {
      return await this.dispatch<ExecuteSendOutcome>({ kind: "send", req }, hooks);
    } finally {
      await lock?.release();
    }
  }
}
