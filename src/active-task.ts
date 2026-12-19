import type { JobProgressTracker } from "./observation.js";
import type { JobMeta, JobResult, ThinkingLevel } from "./types.js";

export interface ActiveTask {
  meta: JobMeta;
  finalPrompt: string;
  attachedPaths: string[];
  conversationUrl?: string;
  reuseCurrent: boolean;
  force: boolean;
  model?: string;
  modelExplicit: boolean;
  thinkingLevel?: ThinkingLevel;
  thinkingLevelExplicit: boolean;
  imageOutputDir?: string;
  canceled: boolean;
  settled: boolean;
  responseMarkdown?: string;
  enqueuedAtMs: number;
  startedAtMs?: number;
  progress: JobProgressTracker;
  lastProgressPersistMs: number;
  persistChain: Promise<void>;
  donePromise: Promise<JobResult>;
  resolveDone: (res: JobResult) => void;
}
