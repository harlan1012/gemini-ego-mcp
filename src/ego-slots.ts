import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { acquireStartupGate, StartupGateHandle } from "./startup-gate.js";
import { AppConfig, McpToolError } from "./types.js";

export const EGO_CAPACITY = 2;

interface Options {
  config: AppConfig;
  signal: AbortSignal;
  isCanceled?: () => boolean;
  sending: boolean;
  guardDraft?: boolean;
}

function assertRunning(o: Options) {
  o.signal.throwIfAborted();
  if (o.isCanceled?.())
    throw new McpToolError("SEND_FAILED", "Canceled while waiting for an Ego slot.");
}

// Orca and Antigravity launch independent stdio processes. Admission and
// pacing must be shared even when both local queues are empty.
async function pace(o: Options, lockRoot: string) {
  const interval = Math.max(o.guardDraft ? 5000 : 0, o.config.limits.minIntervalSeconds * 1000);
  if (!o.sending || interval <= 0) return;
  const gate = await acquireStartupGate({
    lockRoot,
    key: "ego-pacing",
    signal: o.signal,
    waitTimeoutMs: interval + 3000,
    holdTimeoutMs: interval + 5000,
  });
  if (!gate.acquired) throw new McpToolError("QUEUE_FULL", "Ego pacing gate unavailable.");
  try {
    const file = path.join(lockRoot, "ego-last-start");
    const last = fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0;
    const end = Math.min(last, Date.now()) + interval;
    while (Date.now() < end) {
      assertRunning(o);
      await sleep(Math.min(200, end - Date.now()), undefined, { signal: o.signal });
    }
    assertRunning(o);
    fs.writeFileSync(file, "");
  } finally {
    await gate.release();
  }
}

export async function withEgoSlot<T>(o: Options, run: (submitted: () => void) => Promise<T>): Promise<T> {
  const lockRoot = path.join(o.config.homeDir, "locks");
  const holdTimeoutMs =
    o.config.limits.responseTimeoutSeconds * 1000 + 150000 + o.config.limits.minIntervalSeconds * 2000;
  const end = Date.now() + (o.sending ? holdTimeoutMs : 1600);
  let slot: StartupGateHandle | undefined;
  do {
    for (let i = 0; i < EGO_CAPACITY; i++) {
      assertRunning(o);
      const lease = await acquireStartupGate({
        lockRoot,
        key: "ego-slot-" + i,
        holdTimeoutMs: holdTimeoutMs + 90000,
        signal: o.signal,
        pollMs: 20,
        waitTimeoutMs: 10,
      });
      if (lease.acquired) {
        slot = lease;
        break;
      }
      if (!lease.timedOut)
        throw new McpToolError("QUEUE_FULL", "Ego slot unavailable; no window opened.");
    }
    if (!slot) await sleep(350, undefined, { signal: o.signal });
  } while (!slot && Date.now() < end);
  if (!slot)
    throw new McpToolError(
      "QUEUE_FULL",
      "Both Ego slots are occupied. Use gemini_result with a job_id."
    );
  // The account may mirror a draft into a newly opened page. Only overlap
  // response generation after the previous submission is confirmed.
  let draft: StartupGateHandle | undefined;
  let started = false;
  let recorded = false;
  const submitted = () => {
    if (!draft?.acquired || recorded || !started) return;
    // Stamp before unlocking so independent clients also wait after a slow upload.
    // If no confirmation arrives, conservatively pace from the end of the job.
    fs.writeFileSync(path.join(lockRoot, "ego-last-start"), "");
    recorded = true;
    void draft.release();
  };
  try {
    if (o.sending && o.guardDraft) {
      const deadline = Date.now() + 90000;
      do {
        assertRunning(o);
        draft = await acquireStartupGate({
          lockRoot, key: "ego-draft", holdTimeoutMs, signal: o.signal, waitTimeoutMs: 300,
        });
        if (!draft.acquired && !draft.timedOut) break;
      } while (!draft.acquired && Date.now() < deadline);
      if (!draft.acquired) throw new McpToolError("COMPOSER_BUSY", "Ego submission in progress.");
    }
    await pace(o, lockRoot);
    assertRunning(o);
    started = true;
    return await run(submitted);
  } finally {
    try {
      submitted();
    } finally {
      await draft?.release();
      await slot.release();
    }
  }
}
