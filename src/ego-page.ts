import fs from "node:fs";
import type { Download, FileChooser, Locator, Page } from "./web-ui.js";
import { McpToolError } from "./types.js";

// Only the documented ego-browser nodejs API is available inside this process.
export interface NativePage {
  url(): Promise<string>;
  title(): Promise<string>;
  goto(url: string): Promise<unknown>;
  snapshot(): Promise<unknown>;
  evaluate<T, A>(fn: (a: A) => T, arg?: A): Promise<T>;
  click(selector: string, opts: object): Promise<unknown>;
  hover(selector: string, opts: object): Promise<unknown>;
  fill(selector: string, value: string): Promise<unknown>;
  setInputFiles(selector: string, paths: string[]): Promise<unknown>;
  waitForFileChooser(opts: { timeout: number }): Promise<FileChooser>;
  waitForEvent(event: "download", opts: { timeout: number }): Promise<Download>;
  keyboard: Page["keyboard"];
  screenshot(opts: { path: string }): Promise<unknown>;
  cdp(method: string, params: object): Promise<{ data: string }>;
}

type Step = { selector: string; index: number };
type Read = "visible" | "count" | "text" | "html" | "attr" | "focus" | "scroll" | "bounds";

// Resolve relative selectors only within p1. No document mutations or global browser input.
function query({ steps, kind, key }: { steps: Step[]; kind: Read; key?: string }) {
  let el: HTMLElement | undefined;
  const last = steps.length - 1;
  for (const [i, step] of steps.entries()) {
    const root: ParentNode = el ?? document;
    const text = step.selector.match(/^button:has-text\(['"](.+)['"]\)$/);
    const all: HTMLElement[] = Array.from(
      root.querySelectorAll<HTMLElement>(text ? "button" : step.selector)
    );
    const items = text ? all.filter((b) => b.innerText.includes(text[1])) : all;
    if (i === last && kind === "count") return items.length;
    el = items[step.index];
    if (!el) return kind === "count" ? 0 : null;
  }
  if (!el) return null;
  switch (kind) {
    case "visible":
      return !!el.getClientRects().length && el.checkVisibility();
    case "text":
      return el.innerText ?? el.textContent;
    case "html":
      return el.innerHTML;
    case "attr":
      return el.getAttribute(key!);
    case "focus":
      el.focus();
      return null;
    case "scroll":
      el.scrollIntoView({ block: "nearest" });
      return null;
    case "bounds": {
      const r = el.getBoundingClientRect();
      return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height, scale: 1 };
    }
  }
}

class EgoLocator implements Locator {
  constructor(
    private readonly page: EgoPage,
    private readonly steps: Step[]
  ) {}
  locator(selector: string) {
    return new EgoLocator(this.page, [...this.steps, { selector, index: 0 }]);
  }
  nth(index: number) {
    return new EgoLocator(this.page, [...this.steps.slice(0, -1), { ...this.steps.at(-1)!, index }]);
  }
  first() {
    return this.nth(0);
  }
  private get target() {
    return this.steps.map((s) => "loc=css:" + s.selector + " >> nth=" + s.index).join(" >> ");
  }
  private async read(kind: Read, key?: string) {
    return this.page.raw.evaluate(query, { steps: this.steps, kind, key });
  }
  async count() {
    return Number(await this.read("count"));
  }
  async isVisible() {
    return !!(await this.read("visible"));
  }
  async innerText() {
    return String((await this.read("text")) ?? "");
  }
  async innerHTML() {
    return String((await this.read("html")) ?? "");
  }
  async getAttribute(key: string) {
    const value = await this.read("attr", key);
    return typeof value === "string" ? value : null;
  }
  async click(opts: object = {}) {
    await this.page.beforeInput();
    return this.page.raw.click(this.target, { ...opts, label: "Use Gemini control" });
  }
  async hover(opts: object = {}) {
    await this.page.beforeInput();
    return this.page.raw.hover(this.target, { ...opts, label: "Inspect Gemini control" });
  }
  async focus() {
    await this.page.beforeInput();
    return this.read("focus");
  }
  async fill(text: string) {
    await this.page.beforeInput();
    return this.page.raw.fill(this.target, text);
  }
  async setInputFiles(paths: string[]) {
    await this.page.beforeInput();
    return this.page.raw.setInputFiles(this.target, paths);
  }
  async scrollIntoViewIfNeeded() {
    await this.page.beforeInput();
    return this.read("scroll");
  }
  async screenshot(opts: { path: string }) {
    const clip = await this.read("bounds");
    if (!clip) throw new Error("Missing image bounds");
    const { data } = await this.page.raw.cdp("Page.captureScreenshot", {
      format: "png",
      clip,
      captureBeyondViewport: true,
    });
    fs.writeFileSync(opts.path, Buffer.from(data, "base64"));
  }
}

export class EgoPage implements Page {
  private currentUrl = "";
  private closed = false;
  constructor(
    readonly raw: NativePage,
    private readonly canceled: () => boolean
  ) {}
  locator(selector: string) {
    return new EgoLocator(this, [{ selector, index: 0 }]);
  }
  async refresh() {
    try {
      this.currentUrl = await this.raw.url();
    } catch (err) {
      this.closed = true;
      throw err;
    }
    return this.currentUrl;
  }
  url() {
    return this.currentUrl;
  }
  isClosed() {
    return this.closed;
  }
  title() {
    return this.raw.title();
  }
  async goto(url: string) {
    await this.raw.goto(url);
    await this.refresh();
    await this.raw.snapshot();
  }
  async beforeInput() {
    if (this.canceled()) throw new McpToolError("SEND_FAILED", "Ego job canceled before input");
    const url = new URL(await this.refresh());
    if (url.origin !== "https://gemini.google.com")
      throw new McpToolError("LOGIN_REQUIRED", "Ego left Gemini. No input sent.");
    await this.raw.snapshot();
  }
  async evaluate<T, A>(fn: (a: A) => T, arg?: A) {
    await this.refresh();
    return this.raw.evaluate(fn, arg);
  }
  keyboard = {
    press: async (key: string) => {
      await this.beforeInput();
      return this.raw.keyboard.press(key);
    },
    insertText: async (text: string) => {
      await this.beforeInput();
      return this.raw.keyboard.insertText(text);
    },
  };
  screenshot(opts: { path: string }) {
    return this.raw.screenshot({ path: opts.path });
  }
  waitForEvent(event: "filechooser", opts: { timeout: number }): Promise<FileChooser>;
  waitForEvent(event: "download", opts: { timeout: number }): Promise<Download>;
  waitForEvent(event: "filechooser" | "download", opts: { timeout: number }) {
    return event === "filechooser"
      ? this.raw.waitForFileChooser(opts)
      : this.raw.waitForEvent(event, opts);
  }
}
