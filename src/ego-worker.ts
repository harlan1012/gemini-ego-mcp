import fs from "node:fs";
import path from "node:path";
import { assertReadyAndLoggedIn, clearDraftOrFail } from "./cdp-actions.js";
import {
  anyVisible,
  collectUiSnapshot,
  detectAuthOrCaptcha,
  detectExistingThreadMode,
  extractLatestResponseMarkdown,
  firstVisible,
  readModelLabel,
  readObservedActiveChips,
} from "./cdp-dom.js";
import { executeImageGeneration } from "./cdp-image.js";
import { EgoPage, NativePage } from "./ego-page.js";
import type { DriverProgressEvent, ExecuteSendHooks, ExecuteSendRequest } from "./driver.js";
import { verifyObservedMode } from "./mode-guard.js";
import { AppConfig, JobError, Logger, McpToolError, StatusReport, toJobError } from "./types.js";
import { executeStandardTurn } from "./web-turn.js";

export type Command =
  | { kind: "status" }
  | { kind: "inspect"; probeDir: string }
  | { kind: "read"; url: string; thinking: boolean }
  | { kind: "send"; req: ExecuteSendRequest };

export type Frame =
  | { kind: "progress"; data: DriverProgressEvent }
  | { kind: "url"; data: string }
  | { kind: "result"; data: unknown }
  | { kind: "error"; data: JobError };

interface Space {
  spaceId: number;
  page(label: string): NativePage;
  handOff(): Promise<void>;
}
interface WorkerInput {
  command: Command;
  config: AppConfig;
  spaceName: string;
  events: string;
}
const logger: Logger = { info() {}, warn() {}, error() {} };

export function checkUrl(url: string, thread = false) {
  const u = new URL(url);
  if (
    u.origin !== "https://gemini.google.com" ||
    u.username ||
    u.password ||
    !(thread ? /^\/(?:u\/\d+\/)?app\/[\w-]+\/?$/ : /^\/(?:u\/\d+\/)?app\/?$/).test(u.pathname) ||
    u.search ||
    u.hash
  ) {
    throw new McpToolError("INVALID_INPUT", "Expected a Gemini /app or explicit /app/<thread> URL.");
  }
  return u.href;
}

async function probe(page: EgoPage, config: AppConfig): Promise<StatusReport> {
  const s = config.selectors;
  const gate = await detectAuthOrCaptcha(page, s);
  const composer = !gate && (await firstVisible(page, s.composer));
  const chips = composer ? ((await readObservedActiveChips(page, s)) ?? []) : [];
  return {
    ok: !!composer,
    browser: "Ego",
    cdp_url: "",
    cdp_reachable: false,
    gemini_tab_found: true,
    window_or_page_ready: !!composer,
    logged_in: !!composer,
    ...(gate ? { needs_user_action: gate } : {}),
    observed_mode: composer
      ? ((await detectExistingThreadMode(page)) ??
        (verifyObservedMode("task", chips, s).ok ? "task" : "chat"))
      : "unknown",
    observed_active_chips: chips,
    model_label: composer ? await readModelLabel(page, s) : undefined,
    default_model: config.defaultModel,
    default_thinking_level: config.defaultThinkingLevel,
    allow_task_mode: config.allowTaskMode,
    config_source: config.configSource,
    home_dir: config.homeDir,
    message: "Isolated Ego TaskSpace. Chrome CDP is not used.",
  };
}

async function inspect(page: EgoPage, config: AppConfig, dir: string) {
  const snapshot = await collectUiSnapshot(page, config.selectors);
  const screenshot = path.join(dir, "screenshot.png");
  const dump = path.join(dir, "ui-dump.json");
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: screenshot });
  const report = {
    ok: true,
    probe_dir: dir,
    url: snapshot.url,
    title: snapshot.title,
    logged_in: true,
    observed_active_chips: snapshot.observedActiveChips,
    model_label: snapshot.modelLabel,
    selector_hits: snapshot.selectorHits,
    visible_buttons: snapshot.visibleButtons,
    screenshot_path: screenshot,
    dump_path: dump,
  };
  fs.writeFileSync(dump, JSON.stringify(report, null, 2), "utf8");
  return report;
}

async function run(page: EgoPage, config: AppConfig, cmd: Command, hooks: ExecuteSendHooks) {
  const s = config.selectors;
  const browser = { isConnected: () => !page.isClosed() };
  if (cmd.kind === "status") return probe(page, config);
  const composer = await assertReadyAndLoggedIn(browser, page, s);
  if (cmd.kind === "inspect") return inspect(page, config, cmd.probeDir);
  if (cmd.kind === "read") {
    if ((await anyVisible(page, s.stopButton)) || (await anyVisible(page, s.streamingIndicators)))
      return { done: false };
    const markdown = await extractLatestResponseMarkdown(page, s, 0, cmd.thinking);
    return { done: !!markdown, markdown };
  }
  const req = cmd.req;
  if (
    req.conversationUrl &&
    new URL(await page.refresh()).pathname !== new URL(req.conversationUrl).pathname
  )
    throw new McpToolError("INVALID_INPUT", "The requested Gemini thread did not open in Ego.");
  await clearDraftOrFail({ page, composer, selectors: s, artifactDir: req.artifactDir, force: false });
  const result =
    req.intent === "image"
      ? await executeImageGeneration({ browser, page, composer, req, hooks, config, logger })
      : await executeStandardTurn(config, logger, browser, page, composer, req, hooks);
  const url = await page.refresh();
  result.conversationUrl = /\/app\/[\w-]+/.test(url) ? checkUrl(url, true) : undefined;
  return result;
}

// Executed by ego-browser nodejs, not by the MCP host. The second round which
// releases this space runs independently, even when the worker times out.
export async function work(create: (name: string) => Promise<Space>, input: WorkerInput) {
  const { command, config, spaceName, events } = input;
  const emit = (frame: Frame) => {
    // An aborted MCP client removes this channel. A late browser callback must
    // not recreate it or persist any more data after ownership was released.
    if (!fs.existsSync(events)) return;
    const fd = fs.openSync(events, "r+");
    try {
      fs.writeSync(fd, JSON.stringify(frame) + "\n", fs.fstatSync(fd).size, "utf8");
    } finally {
      fs.closeSync(fd);
    }
  };
  const canceled = () =>
    !fs.existsSync(events) ||
    (command.kind === "send" && fs.existsSync(path.join(command.req.artifactDir, "cancel.request")));
  let space: Space | undefined;
  try {
    const thread =
      command.kind === "read"
        ? command.url
        : command.kind === "send"
          ? command.req.conversationUrl
          : undefined;
    const url = checkUrl(thread ?? config.baseUrl, !!thread);
    if (canceled()) return;
    space = await create(spaceName);
    const page = new EgoPage(space.page("p1"), canceled);
    const hooks: ExecuteSendHooks = {
      isCanceled: canceled,
      onConversationUrl: (data) => {
        if (/\/app\/[\w-]+/.test(data)) emit({ kind: "url", data: checkUrl(data, true) });
      },
      onProgress: (data) => emit({ kind: "progress", data }),
    };
    hooks.onProgress?.({
      kind: "phase",
      phase: "connecting",
      detail: "Ego TaskSpace " + space.spaceId,
    });
    await page.goto(url);
    if (command.kind === "send" && !thread && /\/app\/[\w-]+/.test(await page.refresh())) {
      throw new McpToolError(
        "COMPOSER_BUSY",
        "New Ego page redirected to an existing thread. Refusing to send."
      );
    }
    const result = await run(page, config, command, hooks);
    if ("needs_user_action" in result && result.needs_user_action) await space.handOff();
    emit({ kind: "result", data: { ...result, ego_space_id: space.spaceId } });
  } catch (err) {
    const error = toJobError(err);
    if (space && (error.code === "LOGIN_REQUIRED" || error.code === "HUMAN_VERIFICATION_REQUIRED")) {
      await space.handOff().catch(() => {});
      error.hint = "Complete sign-in or verification in Ego manually. No automatic retry.";
    }
    emit({ kind: "error", data: error });
  }
}
