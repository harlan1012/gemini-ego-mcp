// A narrow boundary shared by the Chrome and Ego drivers.
interface ActionOptions {
  timeout?: number;
  force?: boolean;
  position?: { x: number; y: number };
}
export interface Locator {
  locator(selector: string): Locator;
  first(): Locator;
  nth(index: number): Locator;
  count(): Promise<number>;
  isVisible(): Promise<boolean>;
  innerText(): Promise<string>;
  innerHTML(options?: ActionOptions): Promise<string>;
  getAttribute(name: string): Promise<string | null>;
  click(opts?: ActionOptions): Promise<unknown>;
  hover(opts?: ActionOptions): Promise<unknown>;
  fill(value: string): Promise<unknown>;
  focus(opts?: ActionOptions): Promise<unknown>;
  setInputFiles(paths: string[]): Promise<unknown>;
  scrollIntoViewIfNeeded(): Promise<unknown>;
  screenshot(opts: { path: string }): Promise<unknown>;
}
export interface FileChooser {
  setFiles(paths: string[]): Promise<unknown>;
}
export interface Download {
  suggestedFilename(): string;
  saveAs(path: string): Promise<unknown>;
}
export interface Browser {
  isConnected(): boolean;
}
export interface Page {
  locator(selector: string): Locator;
  evaluate<T, A>(fn: (arg: A) => T, arg: A): Promise<T>;
  evaluate<T>(fn: () => T): Promise<T>;
  url(): string;
  title(): Promise<string>;
  isClosed(): boolean;
  goto(url: string, opts: { waitUntil: "domcontentloaded"; timeout: number }): Promise<unknown>;
  keyboard: { press(key: string): Promise<unknown>; insertText(text: string): Promise<unknown> };
  screenshot(opts: { path: string; fullPage: boolean }): Promise<unknown>;
  waitForEvent(event: "filechooser", opts: { timeout: number }): Promise<FileChooser>;
  waitForEvent(event: "download", opts: { timeout: number }): Promise<Download>;
}
