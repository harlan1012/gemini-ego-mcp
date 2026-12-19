import type { Browser, Page } from "./web-ui.js";
import { assertReadyAndLoggedIn, attachFiles, insertPromptAndConfirmSend } from "./cdp-actions.js";
import { ensureModeModelAndThinking } from "./cdp-model.js";
import { pollStreamToVerdict } from "./cdp-stream.js";
import type { ExecuteSendRequest, ExecuteSendHooks, ExecuteSendOutcome } from "./driver.js";
import type { AppConfig, Logger } from "./types.js";

export async function executeStandardTurn(
  config: AppConfig,
  logger: Logger,
  browser: Browser,
  page: Page,
  composer: Awaited<ReturnType<typeof assertReadyAndLoggedIn>>,
  req: ExecuteSendRequest,
  hooks: ExecuteSendHooks
): Promise<ExecuteSendOutcome> {
  const statusParts = [`mode=${req.mode}`];
  if (req.model) statusParts.push(`model=${req.model}`);
  if (req.thinkingLevel && req.thinkingLevel !== "default") {
    statusParts.push(`thinking=${req.thinkingLevel}`);
  }
  hooks.onProgress?.({
    kind: "phase",
    phase: "verifying_mode",
    detail: statusParts.join(", "),
  });
  const selection = await ensureModeModelAndThinking({
    page,
    requestedMode: req.mode,
    model: req.model,
    modelExplicit: Boolean(req.modelExplicit),
    thinkingLevel: req.thinkingLevel,
    thinkingLevelExplicit: Boolean(req.thinkingLevelExplicit),
    selectors: config.selectors,
    artifactDir: req.artifactDir,
    logger,
  });
  for (const warnMsg of selection.warnings) {
    hooks.onProgress?.({ kind: "warning", message: warnMsg });
  }
  logger.info("executeSend: mode_verified", {
    job_id: req.jobId,
    modeVerified: selection.modeVerified,
    modelLabel: selection.modelLabel,
    thinkingLevelVerified: selection.thinkingLevelVerified,
  });

  if (req.attachedPaths.length > 0) {
    hooks.onProgress?.({
      kind: "phase",
      phase: "uploading",
      detail: `${req.attachedPaths.length} file(s)`,
    });
    await attachFiles({
      browser,
      page,
      attachedPaths: req.attachedPaths,
      selectors: config.selectors,
      artifactDir: req.artifactDir,
      logger,
    });
    logger.info("executeSend: files_attached", {
      job_id: req.jobId,
      count: req.attachedPaths.length,
    });
  }

  hooks.onProgress?.({
    kind: "phase",
    phase: "submitting",
    detail: `prompt_chars=${req.finalPrompt.length}`,
  });
  const beforeResponsesCount = await insertPromptAndConfirmSend({
    browser,
    page,
    composer,
    finalPrompt: req.finalPrompt,
    artifactDir: req.artifactDir,
    jobId: req.jobId,
    config,
    logger,
  });

  return pollStreamToVerdict({
    browser,
    page,
    req,
    hooks,
    beforeResponsesCount,
    modeVerified: selection.modeVerified,
    modelLabel: selection.modelLabel,
    thinkingLevelVerified: selection.thinkingLevelVerified,
    initialWarnings: selection.warnings,
    config,
    logger,
  });
}
