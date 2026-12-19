import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, afterEach, describe, it } from "node:test";
import { promisify } from "node:util";
import vm from "node:vm";
import { setTimeout as sleep } from "node:timers/promises";
import { loadConfig } from "../src/config.js";
import { cleanupScript, EgoDriver } from "../src/ego-driver.js";
import { checkUrl } from "../src/ego-worker.js";
import { withEgoSlot } from "../src/ego-slots.js";
import { FakeDriver } from "../src/fake-driver.js";
import { JobManager } from "../src/jobs.js";
import { AppConfig, Logger, SendInput } from "../src/types.js";

function barrier() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
const log: Logger = { info() {}, warn() {}, error() {} };
const input: SendInput = {
  prompt: "isolated",
  mode: "chat",
  intent: "qa",
  language: "en",
  upload_strategy: "auto",
  truncate_large_files: false,
  raw_prompt: true,
  reuse_current: false,
  force: false,
  include_thinking: false,
  wait_seconds: 0,
};
describe("Ego isolation", () => {
  let config: AppConfig;
  let dir: ReturnType<typeof fs.mkdtempDisposableSync>;
  beforeEach(() => {
    dir = fs.mkdtempDisposableSync(path.join(os.tmpdir(), "ego-mcp-test-"));
    config = loadConfig({ GEMINI_MCP_HOME: dir.path });
    config.limits.minIntervalSeconds = 0;
    config.limits.maxQueueSize = 3;
  });
  afterEach(() => dir.remove());

  it("rejects foreign, redirected and non-thread URLs before sending", () => {
    assert.equal(
      checkUrl("https://gemini.google.com/app/abc123", true),
      "https://gemini.google.com/app/abc123"
    );
    for (const bad of [
      "http://gemini.google.com/app/abc",
      "https://gemini.google.com.evil.test/app/id",
      "https://gemini.google.com/app",
      "https://gemini.google.com/app/123?next=evil",
      "https://gemini.google.com/share/123",
    ])
      assert.throws(() => checkUrl(bad, true));
  });

  it("cleans only the exact named, agent-owned space, never user or handoff pages", async () => {
    let finished = 0;
    for (const ownership of ["user", "agentDelegatedToUser", "agent"]) {
      await vm.runInNewContext("(async()=>{" + cleanupScript("own") + "})()", {
        listTaskSpaces: async () => [
          { name: "someone else", ownership: "agent" },
          { name: "own", ownership },
        ],
        useTaskSpace: async (name: string) => ({
          finish: async ({ keep }: { keep: string[] }) => {
            assert.equal(name, "own");
            assert.equal(ownership, "agent");
            assert.equal(keep.length, 0);
            finished++;
          },
        }),
      });
    }
    assert.equal(finished, 1);
  });

  it("runs two jobs concurrently, bounds submissions, and cancels only the selected job", async () => {
    const driver = Object.assign(new FakeDriver(config, { behavior: "slow", delayMs: 350 }), {
      kind: "ego" as const,
      concurrency: 2,
    });
    const jobs = new JobManager(config, driver, log);
    const attempts = await Promise.allSettled(Array.from({ length: 4 }, () => jobs.submit(input)));
    assert.equal(attempts.filter((a) => a.status === "rejected").length, 1);
    const { active_job_ids: ids, queued_job_ids: waiting } = jobs.getQueueState();
    assert.equal(ids.length, 2);
    assert.equal(waiting.length, 1);
    await assert.rejects(jobs.getResult(), /job_id/);
    await assert.rejects(jobs.submit({ ...input, continue_last: true }), /continue_job_id/);
    const stopped = await jobs.cancel(ids[0]);
    assert.equal(stopped.status, "canceled");
    for (const id of [ids[1], waiting[0]]) {
      const r = await jobs.getResult(id, 4);
      assert.equal(r.status, "done");
      assert.ok(r.response_markdown?.includes(id));
    }
    await jobs.shutdown();
  });

  it("does not let a third process start until one of two slots is released", async () => {
    const options = { config, signal: new AbortController().signal, sending: true };
    const both = barrier();
    const hold = barrier();
    let entries = 0;
    const lock = () =>
      withEgoSlot(options, async () => {
        if (++entries === 2) both.resolve();
        await hold.promise;
      });
    const pair = Promise.all([lock(), lock()]);
    await both.promise;
    const moduleUrl = new URL("../src/ego-slots.js", import.meta.url).href;
    const script =
      "import {withEgoSlot} from " +
      JSON.stringify(moduleUrl) +
      ";const config=" +
      JSON.stringify(config) +
      ";await withEgoSlot({config,signal:new AbortController().signal,sending:true},async()=>{console.log(Date.now())})";
    const third = promisify(execFile)(process.execPath, ["--input-type=module", "-e", script], {
      timeout: 8000,
      windowsHide: true,
    });
    await sleep(450);
    const releaseTime = Date.now();
    hold.resolve();
    await pair;
    assert.ok(Number((await third).stdout.trim()) >= releaseTime);
  });

  it("releases slots on failure and enforces cross-client pacing", async () => {
    const options = { config, signal: new AbortController().signal, sending: true };
    config.limits.minIntervalSeconds = 0.15;
    const start = Date.now();
    await assert.rejects(
      withEgoSlot(options, async () => {
        throw new Error("fault");
      }),
      /fault/
    );
    await withEgoSlot(options, async () => assert.ok(Date.now() - start >= 140));
    assert.equal(
      fs.readdirSync(path.join(dir.path, "locks")).filter((x) => x.endsWith(".lock")).length,
      0
    );
  });

  it("holds new pages until submit but overlaps response generation", async () => {
    const options = { config, signal: new AbortController().signal, sending: true, guardDraft: true };
    const submitted = barrier(), streaming = barrier(), entered = barrier();
    const first = withEgoSlot(options, async (release) => {
      entered.resolve();
      await submitted.promise;
      release();
      await streaming.promise;
    });
    await entered.promise;
    let started = false;
    const second = withEgoSlot(options, async () => { started = true; });
    try {
      await sleep(200);
      assert.equal(started, false);
      const confirmedAt = Date.now();
      submitted.resolve();
      await second;
      assert.ok(Date.now() - confirmedAt >= 5000, "wait five seconds after confirmation");
      assert.equal(started, true);
    } finally {
      submitted.resolve();
      streaming.resolve();
      await first;
    }
  });

  it("never repurposes an active tab", async () => {
    const driver = new EgoDriver(config, log);
    await assert.rejects(
      driver.executeSend(
        {
          intent: "qa",
          mode: "chat",
          reuseCurrent: true,
          finalPrompt: "test",
          attachedPaths: [],
          jobId: "test",
          artifactDir: dir.path,
          force: true,
          includeThinking: false,
        },
        { isCanceled: () => false, onConversationUrl() {} }
      ),
      /never targets/
    );
  });
});
