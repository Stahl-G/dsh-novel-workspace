import { storyText } from "./story-language.js";
import { useCallback, useEffect, useRef, useState } from "react";
// Type-only: erased from the browser bundle, but a modality added to the host registry
// without a label below becomes a type error instead of an unlabelled chip.
import type { DramaAdapterModality, DramaAdapterStatus } from "../drama-adapters.js";
import { productionCompleteness, targetDisplayName, type DramaDocumentTarget, type DramaEpisodeProduction, type DramaProductionSection } from "./drama-production.js";
import { endpoint, handleTabKey } from "./workbench-ui.js";

export { targetDisplayName };
import type { CanvasViewport } from "./canvas-viewport.js";
import { ProductionCanvas } from "./production-canvas.js";
import { nativeBatchPrompt, nativeCompositionPrompt, nativeProductionPrompt } from "./production-prompts.js";
import { activeProductionJobId, compositionInFlight, createPendingJob, mediaBelongsToEpisode, queuedItemForJob, reconcileProductionJobs, reconcileSequence, referencesForTarget, reorderSequence, sequenceIssues, sequenceSourceEligible, selectedVersionForTarget, type CanvasPoint, type ProductionJob, type ProductionMediaVersion, type ProductionQueueEntry, type ProductionSequenceItem } from "./production-runtime.js";

interface Props {
  readonly sessionId: string;
  readonly production: DramaEpisodeProduction;
  readonly documents?: Readonly<Record<string, string>> | undefined;
  readonly sessionRunning: boolean;
  readonly queue: readonly ProductionQueueEntry[];
  readonly section: DramaProductionSection;
  readonly selectedId: string | undefined;
  readonly jobs: readonly ProductionJob[];
  readonly versions: readonly ProductionMediaVersion[];
  readonly libraryVersions: readonly ProductionMediaVersion[];
  readonly selections: Readonly<Record<string, string>>;
  readonly manualReferences: Readonly<Record<string, readonly string[]>>;
  readonly sequence: readonly ProductionSequenceItem[];
  readonly canvas: Readonly<Record<string, CanvasPoint>>;
  readonly viewport: CanvasViewport | undefined;
  readonly onSectionChange: (section: DramaProductionSection) => void;
  readonly onSelect: (id: string | undefined) => void;
  readonly onNavigate: (target: DramaDocumentTarget) => void;
  readonly onJobsChange: (jobs: ProductionJob[]) => void;
  readonly onSelectionsChange: (selections: Record<string, string>) => void;
  readonly onManualReferencesChange: (references: Record<string, string[]>) => void;
  readonly onOpenMedia: (path: string) => void;
  readonly onSequenceChange: (sequence: ProductionSequenceItem[]) => void;
  readonly onCanvasChange: (canvas: Record<string, CanvasPoint>) => void;
  readonly onViewportChange: (viewport: CanvasViewport) => void;
  readonly onContinueInChat?: ((targetId: string) => void) | undefined;
  readonly onDispatchPrompt: (prompt: string) => Promise<void>;
  readonly onCancelTurn: () => Promise<void>;
  readonly onRemoveQueued: (itemId: string) => Promise<void>;
  readonly onRefresh: () => void;
}

const SECTION_LABELS: Readonly<Record<DramaProductionSection, string>> = { get shots() { return storyText("镜头清单", "Shot list"); }, get assets() { return storyText("素材", "Assets"); }, get tasks() { return storyText("生成记录", "Generation history"); }, get sequence() { return storyText("成片", "Final cut"); }, get canvas() { return storyText("画布", "Canvas"); } };
const PRIMARY_SECTIONS: readonly DramaProductionSection[] = ["canvas", "assets", "tasks", "sequence"];
const STATUS_LABELS: Readonly<Record<ProductionJob["status"], string>> = { get awaiting_confirmation() { return storyText("等待确认", "Awaiting confirmation"); }, get pending() { return storyText("排队中", "Queued"); }, get running() { return storyText("生成中", "Generating"); }, get dispatched_unknown() { return storyText("状态待确认", "Status unknown"); }, get succeeded() { return storyText("已完成", "Completed"); }, get failed() { return storyText("失败", "Failed"); }, get canceled() { return storyText("已取消", "Canceled"); } };
const ASSET_KIND_LABEL = { get character() { return storyText("人物", "Character"); }, get scene() { return storyText("场景", "Scene"); }, get prop() { return storyText("道具", "Prop"); }, get state() { return storyText("状态", "State"); }, get unknown() { return storyText("设定", "Design"); } } as const;
const JOB_KIND_LABEL = { get image() { return storyText("图片", "Image"); }, get video() { return storyText("视频", "Video"); }, get composition() { return storyText("成片", "Final cut"); } } as const;
/** Where `short-drama-edit` renders the assembled cut, relative to the episode directory. */
const ASSEMBLED_CUT_PATH = "制作成果/成片/成片.mp4";

/** Mirror of the host `/oh-story/drama-preflight` summary: presence only, never values. */
interface DramaPreflight {
  readonly python: { readonly ok: boolean; readonly version?: string; readonly minimum: string };
  readonly adapterConfig: { readonly path: string; readonly generated: boolean; readonly ok: boolean };
  readonly adapters: readonly DramaAdapterStatus[];
}

export function compositionSources(
  production: DramaEpisodeProduction,
  sequence: readonly ProductionSequenceItem[],
  versions: readonly ProductionMediaVersion[]
) {
  const versionById = new Map(versions.map((version) => [version.id, version]));
  const shotById = new Map(production.shots.map((shot) => [shot.id, shot]));
  return sequence.flatMap((item) => {
    const version = item.versionId === undefined ? undefined : versionById.get(item.versionId);
    const path = version?.path;
    if (version === undefined || path === undefined) return [];
    const shot = shotById.get(item.shotId);
    const sourceId = version.kind === "video"
      ? shot?.motion?.id ?? item.shotId
      : version.targetId.startsWith("IMG-") ? version.targetId : item.shotId;
    return [{ shotId: item.shotId, sourceId, kind: version.kind, path, durationSeconds: shot?.durationSeconds }];
  });
}

export function productionCanvasAvailable(production: DramaEpisodeProduction, documents: Readonly<Record<string, string>> | undefined): boolean {
  const screenplay = documents?.[`${production.episodeDirectory}/剧本.md`]?.trim();
  return production.shots.length + production.assets.length + production.visualAssets.length > 0 || (screenplay !== undefined && screenplay !== "");
}

const MODALITY_LABEL: Readonly<Record<DramaAdapterModality, string>> = { get image() { return storyText("图片", "Image"); }, get video() { return storyText("视频", "Video"); }, get tts() { return storyText("语音", "Speech"); }, get music() { return storyText("音乐", "Music"); } };

/**
 * DeepSeek writes the prompts; the pictures, videos, speech and music come from
 * provider APIs that the produce Skill calls. Nothing in the conversation says so,
 * and the keys live in the host environment, so the 生产 view states it up front —
 * as one compact status pill per concern, with the detail one click away.
 */
function ProductionStatus({ sessionId, diagnostics, onNavigate }: {
  readonly sessionId: string;
  readonly diagnostics: DramaEpisodeProduction["diagnostics"];
  readonly onNavigate: (target: DramaDocumentTarget) => void;
}) {
  const [preflight, setPreflight] = useState<DramaPreflight | "failed">();
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  // The summary is host-wide (the route ignores sessionId); the id only keeps
  // the URL shape shared with every other workbench endpoint.
  useEffect(() => {
    const controller = new AbortController();
    void fetch(endpoint("drama-preflight", sessionId), { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
        const summary = await response.json() as DramaPreflight;
        if (!controller.signal.aborted) setPreflight(summary);
      })
      .catch(() => { if (!controller.signal.aborted) setPreflight("failed"); });
    return () => { controller.abort(); };
  }, [attempt, sessionId]);
  const configured = typeof preflight === "object" ? preflight.adapters.filter((adapter) => adapter.configured).length : 0;
  const total = typeof preflight === "object" ? preflight.adapters.length : 0;
  const environmentTone = typeof preflight !== "object" ? "neutral" : !preflight.python.ok || !preflight.adapterConfig.ok ? "error" : configured === total ? "ready" : configured > 0 ? "partial" : "idle";
  const protocolErrors = diagnostics.filter((item) => item.severity === "error").length;
  const adapterFile = typeof preflight === "object" ? preflight.adapterConfig.path.split(/[\\/]/u).at(-1) : undefined;
  const detailTone = protocolErrors > 0 ? "error" : diagnostics.length > 0 ? "warning" : environmentTone;
  const detailSummary = preflight === "failed" ? storyText("检查失败", "Check failed")
    : protocolErrors > 0 ? storyText(`${String(protocolErrors)} 项需要处理`, `${String(protocolErrors)} issues to resolve`)
      : diagnostics.length > 0 ? storyText(`${String(diagnostics.length)} 项提醒`, `${String(diagnostics.length)} notices`)
        : typeof preflight !== "object" ? storyText("检查中…", "Checking…")
          : !preflight.python.ok || !preflight.adapterConfig.ok ? storyText("需要配置", "Setup required")
            : configured === total ? storyText("制作就绪", "Ready for production") : storyText("部分能力可用", "Partially available");
  return <div className="oh-story-production-status">
    <div className="oh-story-status-pills">
      <button type="button" className="oh-story-status-pill" data-tone={detailTone} aria-expanded={open} aria-controls="oh-story-production-details" onClick={() => { setOpen((current) => !current); }}>
        <i aria-hidden="true" />{storyText("制作详情", "Production details")}<em>{detailSummary}</em><b aria-hidden="true" />
      </button>
    </div>
    {open && <div id="oh-story-production-details" className="oh-story-production-details">
    {preflight === "failed" && <section className="oh-story-status-panel" aria-label={storyText("制作环境检查失败", "Production environment check failed")}><p>{storyText("暂时无法检查制作能力。你仍可整理画布和素材，生成前请重新检查。", "Could not check production capabilities. You can organize the canvas and assets. Check again before generating.")}</p><button type="button" onClick={() => { setPreflight(undefined); setAttempt((value) => value + 1); }}>{storyText("重新检查", "Check again")}</button></section>}
    {typeof preflight === "object" && <section className="oh-story-status-panel" id="oh-story-production-environment" aria-label={storyText("媒体生成环境详情", "Media generation environment")}>
      <ul className="oh-story-provider-list">
        <li data-ready={preflight.python.ok || undefined} data-error={!preflight.python.ok || undefined}><i aria-hidden="true" /><span>{storyText("运行", "Runtime")}</span><strong>Python</strong><small>{preflight.python.ok ? preflight.python.version : storyText(`${preflight.python.version ?? storyText("未找到", "Not found")} · 短剧脚本需要 ${preflight.python.minimum}+`, `${preflight.python.version ?? storyText("未找到", "Not found")} · Drama scripts require ${preflight.python.minimum}+`)}</small></li>
        {preflight.adapters.map((adapter) => <li key={adapter.name} data-ready={adapter.configured || undefined}>
          <i aria-hidden="true" /><span>{MODALITY_LABEL[adapter.modality]}</span><strong>{adapter.label}</strong>
          {adapter.configured ? <small>{storyText("已配置", "Configured")}</small> : <small>{storyText("缺 ", "Missing ")}{adapter.missing.map((name) => <code key={name}>{name}</code>)}</small>}
        </li>)}
      </ul>
      <p>{storyText("DeepSeek 只负责写提示词，图片、视频、语音、音乐由这些供应商 API 生成。Key 写在启动 DSH 之前的宿主机环境变量里", "DeepSeek writes prompts. These provider APIs generate images, video, speech and music. Set the keys in the host environment before starting DSH")}{configured === 0 ? storyText("；现在一个都没配置，生产任务会在调用供应商之前停下", ". No providers are configured, so production will stop before calling a provider") : ""}{storyText("。详见 README「媒体生成 API」。", ". See “Media generation APIs” in the README.")}</p>
      <footer>
        <span>{storyText("Adapter 配置", "Adapter configuration")}{preflight.adapterConfig.generated ? storyText("（自动登记）", "(registered automatically)") : storyText("（自定义）", "(custom)")}{preflight.adapterConfig.ok ? "" : storyText(" · 写入失败", " · Write failed")}</span>
        <code title={preflight.adapterConfig.path}>{adapterFile}</code>
        <button type="button" onClick={() => { void navigator.clipboard.writeText(preflight.adapterConfig.path).then(() => { setCopied(true); setTimeout(() => { setCopied(false); }, 1500); }); }}>{copied ? storyText("已复制", "Copied") : storyText("复制路径", "Copy path")}</button>
      </footer>
    </section>}
    {diagnostics.length > 0 && <section className="oh-story-status-panel oh-story-production-diagnostics" id="oh-story-production-diagnostics" aria-label={storyText("文档格式提醒", "Document format issues")}>
      <ul>{diagnostics.slice(0, 8).map((item) => <li data-severity={item.severity} key={`${item.path}:${String(item.offset)}:${item.code}`}>
        <button type="button" onClick={() => { onNavigate({ path: item.path, offset: item.offset, id: item.targetId ?? item.code }); }}>{item.path.split("/").at(-1)}<span>:{item.line}</span></button>
        <span>{item.message}</span>
      </li>)}</ul>
      {diagnostics.length > 8 && <p>{storyText("另有 ", "Plus ")}{diagnostics.length - 8}{storyText(" 项，请按文档位置修复。", " more. Fix them in the indicated documents.")}</p>}
    </section>}
    </div>}
  </div>;
}

export function DramaProductionView(props: Props) {
  const [notice, setNotice] = useState<string>();
  const jobsRef = useRef(props.jobs);
  const commitJobs = useCallback((next: ProductionJob[]) => {
    jobsRef.current = next;
    props.onJobsChange(next);
  }, [props.onJobsChange]);
  useEffect(() => { jobsRef.current = props.jobs; }, [props.jobs]);

  useEffect(() => {
    const next = reconcileSequence(props.production.shots.map((shot) => shot.id), props.sequence, props.versions, props.selections, props.production.episodeDirectory);
    if (JSON.stringify(next) !== JSON.stringify(props.sequence)) props.onSequenceChange(next);
  }, [props.production.shots, props.selections, props.sequence, props.versions]);

  useEffect(() => {
    const next = reconcileProductionJobs(props.jobs, props.queue, props.sessionRunning, props.versions);
    if (JSON.stringify(next) !== JSON.stringify(props.jobs)) commitJobs(next);
  }, [commitJobs, props.jobs, props.queue, props.sessionRunning, props.versions]);

  const dispatchJob = async (job: ProductionJob, references: readonly ProductionMediaVersion[] = []) => {
    commitJobs([...jobsRef.current, { ...job, status: "awaiting_confirmation" }]);
    if (props.section !== "canvas") props.onSectionChange("tasks");
    try {
      await props.onDispatchPrompt(nativeProductionPrompt(props.production, job, references));
      setNotice(storyText(`${targetDisplayName(props.production, job.targetId)} 正在准备；请在 Chat 核对后确认。`, `Preparing ${targetDisplayName(props.production, job.targetId)}. Review and confirm in Chat.`));
    } catch (error) {
      commitJobs(jobsRef.current.map((item) => item.id === job.id ? { ...item, status: "failed", error: error instanceof Error ? error.message : String(error) } : item));
    }
  };

  const createJob = async (targetId: string, kind: "image" | "video", prompt: string) => {
    if (prompt.trim() === "") { setNotice(storyText(`${targetId} 没有可投产提示词。`, `No production-ready prompts for ${targetId}.`)); return; }
    const job = createPendingJob({ id: crypto.randomUUID(), targetId, kind, prompt });
    await dispatchJob(job, kind === "video" ? referencesForTarget(targetId, props.production, props.versions, props.selections, props.libraryVersions, props.manualReferences) : []);
  };

  const createBatch = async (kind: "image" | "video") => {
    const candidates = props.production.shots.flatMap((shot) => { const prompt = kind === "image" ? shot.keyframePrompt : shot.motion?.prompt; return prompt === undefined ? [] : [{ id: shot.id, prompt }]; });
    if (candidates.length === 0) { setNotice(kind === "image" ? storyText("没有可投产的关键帧提示词。", "No keyframe prompts are ready for production.") : storyText("没有可投产的视频提示词。", "No video prompts are ready for production.")); return; }
    const job = createPendingJob({ id: crypto.randomUUID(), targetId: kind === "image" ? "BATCH-KEYFRAMES" : "BATCH-VIDEOS", kind, prompt: candidates.map((item) => `${item.id}\n${item.prompt}`).join("\n\n"), expectedOutputs: candidates.length });
    commitJobs([...jobsRef.current, { ...job, status: "awaiting_confirmation" }]); props.onSectionChange("tasks");
    try { await props.onDispatchPrompt(nativeBatchPrompt(props.production, job, candidates)); setNotice(storyText(`${String(candidates.length)} 个镜头正在准备同一批次预检；请在 Chat 核对后明确确认。`, `Preparing ${String(candidates.length)} shots for batch review. Review and confirm in Chat.`)); }
    catch (error) { commitJobs(jobsRef.current.map((item) => item.id === job.id ? { ...item, status: "failed", error: error instanceof Error ? error.message : String(error) } : item)); }
  };

  const dispatchComposition = async (job: ProductionJob) => {
    const ordered = compositionSources(props.production, props.sequence, props.versions);
    commitJobs([...jobsRef.current, job]); props.onSectionChange("tasks");
    try { await props.onDispatchPrompt(nativeCompositionPrompt(props.production, job, ordered)); setNotice(storyText("成片任务已提交；涉及文件、渲染和写入的操作仍会按右侧对话中的确认流程执行。", "Final cut submitted. Confirm file, rendering and write operations in Chat.")); }
    catch (error) { commitJobs(jobsRef.current.map((item) => item.id === job.id ? { ...item, status: "failed", error: error instanceof Error ? error.message : String(error) } : item)); }
  };

  const cancelJob = async (job: ProductionJob) => {
    try { await props.onCancelTurn(); commitJobs(jobsRef.current.map((item) => item.id === job.id ? { ...item, status: "canceled", progress: 0 } : item)); setNotice(storyText("已请求停止当前生成；队列中的其他任务会保留。", "Stop requested for the current job. Other queued jobs are retained.")); }
    catch (error) { setNotice(error instanceof Error ? error.message : String(error)); }
  };
  const removeQueuedJob = async (job: ProductionJob, itemId: string) => {
    try { await props.onRemoveQueued(itemId); commitJobs(jobsRef.current.map((item) => item.id === job.id ? { ...item, status: "canceled", progress: 0 } : item)); setNotice(storyText(`${job.targetId} 已从 DSH Queue 移除。`, `Removed ${job.targetId} from the DSH queue.`)); }
    catch (error) { setNotice(error instanceof Error ? error.message : String(error)); }
  };
  const composeSequence = () => {
    const issues = sequenceIssues(props.sequence, props.versions, props.production.episodeDirectory);
    if (issues.length > 0) { setNotice(issues[0]); return; }
    // short-drama-edit renders to this fixed path, so the job correlates on the deliverable
    // rather than on a job id in the filename, and ignores a cut that was already there.
    const outputPath = `${props.production.episodeDirectory}/${ASSEMBLED_CUT_PATH}`;
    void dispatchComposition(createPendingJob({
      id: crypto.randomUUID(),
      targetId: props.production.episodeDirectory,
      kind: "composition",
      prompt: storyText("按成片顺序合成", "Assemble in sequence order"),
      outputPath,
      supersededOutputIds: props.libraryVersions.flatMap((version) => version.path === outputPath ? [version.id] : [])
    }));
  };

  const activeJobs = props.jobs.filter((job) => job.status === "awaiting_confirmation" || job.status === "running" || job.status === "pending").length;
  const canvasAvailable = productionCanvasAvailable(props.production, props.documents);
  return <div className="oh-story-production">
    <div className="oh-story-production-bar"><div className="oh-story-production-tabs" role="tablist" aria-label={storyText("短剧生产视图", "Drama production view")}>{PRIMARY_SECTIONS.map((item) => <button type="button" role="tab" tabIndex={props.section === item || (props.section === "shots" && item === "canvas") ? 0 : -1} aria-selected={props.section === item} key={item} onKeyDown={(event) => { handleTabKey(event, PRIMARY_SECTIONS, item, props.onSectionChange); }} onClick={() => { props.onSectionChange(item); }}>{SECTION_LABELS[item]}</button>)}</div><div className="oh-story-production-meta"><span className="oh-story-production-summary">{props.production.shots.length}{storyText(" 个镜头 · ", " shots · ")}{props.production.assets.length + props.production.visualAssets.length}{storyText(" 项素材", " assets")}{activeJobs > 0 ? storyText(` · ${String(activeJobs)} 项制作中`, ` · ${String(activeJobs)} in production`) : ""}</span><button type="button" className="oh-story-shot-list-trigger" aria-pressed={props.section === "shots"} onClick={() => { props.onSectionChange("shots"); }}>{storyText("镜头清单", "Shot list")}</button><button type="button" onClick={props.onRefresh}>{storyText("刷新", "Refresh")}</button></div></div>
    <ProductionStatus sessionId={props.sessionId} diagnostics={props.production.diagnostics} onNavigate={props.onNavigate} />
    {notice !== undefined && <div className="oh-story-production-notice" role="status"><span>{notice}</span><button type="button" aria-label={storyText("关闭提示", "Dismiss")} onClick={() => { setNotice(undefined); }}>×</button></div>}
    {props.section === "shots" && <ShotBoard {...props} onCreateJob={createJob} onBatch={createBatch} />}
    {props.section === "assets" && <AssetBoard {...props} onCreateJob={createJob} />}
    {props.section === "tasks" && <TaskBoard production={props.production} jobs={props.jobs} queue={props.queue} sessionRunning={props.sessionRunning} onCancel={cancelJob} onRemoveQueued={removeQueuedJob} />}
    {props.section === "sequence" && <SequenceBoard {...props} production={props.production} episodeDirectory={props.production.episodeDirectory} onCompose={composeSequence} />}
    {props.section === "canvas" && (canvasAvailable
      ? <ProductionCanvas production={props.production} documents={props.documents} selectedId={props.selectedId} canvas={props.canvas} viewport={props.viewport} versions={props.versions} jobs={props.jobs} selections={props.selections} onSelectionsChange={props.onSelectionsChange} onPrepare={createJob} onOpenMedia={props.onOpenMedia} onContinueInChat={props.onContinueInChat} onSelect={props.onSelect} onNavigate={props.onNavigate} onCanvasChange={props.onCanvasChange} onViewportChange={props.onViewportChange} />
      : <section className="oh-story-canvas-shell" aria-label={storyText("短剧素材与镜头关系画布", "Drama assets and shots canvas")}><MissingDocument document={`${props.production.episodeDirectory}/分镜.md`} documentPaths={props.production.documentPaths} what={storyText("关系", "Relationships")} skill="/short-drama-storyboard" onNavigate={props.onNavigate} /></section>)}
  </div>;
}

function ShotBoard(props: Props & { readonly onCreateJob: (targetId: string, kind: "image" | "video", prompt: string) => Promise<void>; readonly onBatch: (kind: "image" | "video") => Promise<void> }) {
  const selectedRef = useScrollIntoView(props.selectedId);
  if (props.production.shots.length === 0) return <section className="oh-story-shot-board"><MissingDocument document={`${props.production.episodeDirectory}/分镜.md`} documentPaths={props.production.documentPaths} what={storyText("镜头", "Shots")} skill="/short-drama-storyboard" onNavigate={props.onNavigate} /></section>;
  return <section className="oh-story-shot-board"><div className="oh-story-production-actions"><button type="button" onClick={() => { void props.onBatch("image"); }}>{storyText("准备批量关键帧", "Prepare keyframes in batch")}</button><button type="button" onClick={() => { void props.onBatch("video"); }}>{storyText("准备批量视频", "Prepare videos in batch")}</button></div><div className="oh-story-shot-grid">{props.production.shots.map((shot) => {
    const completeness = productionCompleteness(shot); const versions = props.versions.filter((version) => version.targetId === shot.id); const selectedImage = selectedVersionForTarget(shot.id, props.versions, props.selections, "image"); const selectedVideo = selectedVersionForTarget(shot.id, props.versions, props.selections, "video"); const selected = selectedVideo ?? selectedImage;
    return <article className="oh-story-shot-card" role="button" tabIndex={0} aria-pressed={props.selectedId === shot.id} aria-label={storyText(`选中镜头 ${shot.title}`, `Select shot ${shot.title}`)} ref={props.selectedId === shot.id ? selectedRef : undefined} data-selected={props.selectedId === shot.id || undefined} key={shot.id} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); props.onSelect(shot.id); } }} onClick={() => { props.onSelect(shot.id); }}>
      {selected === undefined ? <div className="oh-story-shot-placeholder"><strong>{shot.title}</strong><span>{storyText("还没有画面", "No image yet")}</span></div> : <MediaPreview version={selected} />}<header><h3>{shot.title}</h3><span>{shot.durationSeconds === undefined ? storyText("时长待定", "Duration TBD") : storyText(`${String(shot.durationSeconds)} 秒`, `${String(shot.durationSeconds)} seconds`)}</span></header>{shot.shotSpec !== undefined && <p>{shot.shotSpec}</p>}<dl><dt>{storyText("起", "Start")}</dt><dd>{shot.start ?? storyText("未填写", "Unspecified")}</dd><dt>{storyText("终", "End")}</dt><dd>{shot.end ?? storyText("未填写", "Unspecified")}</dd></dl>
      <div className="oh-story-shot-status"><MediaStatusBadge label={storyText("关键帧", "Keyframe")} ready={selectedImage !== undefined} /><MediaStatusBadge label={storyText("视频", "Video")} ready={selectedVideo !== undefined} /><span>{versions.length === 0 ? storyText("暂无成果", "No results yet") : storyText(`${String(versions.length)} 个版本`, `${String(versions.length)} versions`)}</span></div><div className="oh-story-reference-links">{shot.sceneIds.length > 0 ? shot.sceneIds.map((sceneId) => <ReferenceButton key={sceneId} id={sceneId} production={props.production} onNavigate={props.onNavigate} />) : shot.source !== undefined && <ReferenceButton id={shot.source} production={props.production} onNavigate={props.onNavigate} />}{shot.references.map((id) => <ReferenceButton id={id} production={props.production} onNavigate={props.onNavigate} key={id} />)}</div>
      <div className="oh-story-card-actions">{shot.keyframePrompt !== undefined && <button type="button" onClick={(event) => { event.stopPropagation(); void props.onCreateJob(shot.id, "image", shot.keyframePrompt ?? ""); }}>{storyText("准备关键帧", "Prepare keyframe")}</button>}{shot.motion?.prompt !== undefined && <button type="button" onClick={(event) => { event.stopPropagation(); void props.onCreateJob(shot.id, "video", shot.motion?.prompt ?? ""); }}>{storyText("准备视频", "Prepare video")}</button>}</div>{versions.length > 1 && <VersionStrip targetId={shot.id} versions={versions} selections={props.selections} onSelectionsChange={props.onSelectionsChange} />}<details className="oh-story-card-details" onClick={(event) => { event.stopPropagation(); }}><summary>{storyText("制作详情", "Production details")}</summary><p>{shot.id}</p><p>{storyText("关键帧提示词", "Keyframe prompt")}{completeness.keyframe ? storyText("已备", "Ready") : storyText("待补", "Needed")}{storyText(" · 运动提示词", " · Motion prompt")}{completeness.motion ? storyText("已备", "Ready") : storyText("待补", "Needed")}{storyText(" · 参考", " · References")}{completeness.references ? storyText("已关联", "Linked") : storyText("待补", "Needed")}</p><button type="button" onClick={() => { props.onNavigate({ path: shot.path, offset: shot.offset, id: shot.id }); }}>{storyText("查看原文", "View source")}</button></details>
    </article>;
  })}</div></section>;
}

function AssetBoard(props: Props & { readonly onCreateJob: (targetId: string, kind: "image" | "video", prompt: string) => Promise<void> }) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<"all" | "image" | "video">("all");
  const assets = [...props.production.assets, ...props.production.visualAssets.filter((visual) => !props.production.assets.some((asset) => asset.title === visual.title))];
  const needle = query.trim().toLocaleLowerCase();
  const library = props.libraryVersions.filter((version) => (kind === "all" || version.kind === kind) && (needle === "" || `${targetDisplayName(props.production, version.targetId)} ${version.targetId} ${version.path ?? ""}`.toLocaleLowerCase().includes(needle)));
  const selectedRef = useScrollIntoView(props.selectedId);
  const referenceTarget = props.selectedId?.startsWith("SHOT-") === true ? props.selectedId : undefined;
  const toggleReference = (versionId: string) => {
    if (referenceTarget === undefined) return;
    const current = props.manualReferences[referenceTarget] ?? [];
    const next = current.includes(versionId) ? current.filter((id) => id !== versionId) : [...current, versionId];
    const mutable = Object.fromEntries(Object.entries(props.manualReferences).map(([target, ids]) => [target, [...ids]]));
    props.onManualReferencesChange({ ...mutable, [referenceTarget]: next });
  };
  if (assets.length === 0 && props.libraryVersions.length === 0) return <section className="oh-story-assets"><MissingDocument document={`${props.production.episodeDirectory}/图片提示词.md`} documentPaths={props.production.documentPaths} what={storyText("素材", "Assets")} skill="/short-drama-image-prompts" onNavigate={props.onNavigate} /></section>;
  return <section className="oh-story-assets">
    <div className="oh-story-asset-grid">{assets.map((asset) => {
      const prompt = "stableId" in asset ? asset.description : asset.prompt;
      const description = "stableId" in asset ? asset.description.split("\n").find((line) => line.trim() !== "") : asset.purpose ?? asset.reference;
      const versions = props.versions.filter((version) => version.targetId === asset.id);
      const selected = selectedVersionForTarget(asset.id, props.versions, props.selections, "image");
      return <article className="oh-story-asset-card" ref={props.selectedId === asset.id ? selectedRef : undefined} data-selected={props.selectedId === asset.id || undefined} key={asset.id}>
        <div className="oh-story-asset-media" data-kind={asset.kind}>{selected === undefined ? <div className="oh-story-asset-placeholder" aria-hidden="true">{asset.kind === "character" ? storyText("人", "Character") : asset.kind === "scene" ? storyText("景", "Scene") : asset.kind === "prop" ? storyText("物", "Prop") : storyText("设", "Design")}</div> : <MediaPreview version={selected} />}<small>{ASSET_KIND_LABEL[asset.kind]}</small></div>
        <div className="oh-story-asset-head"><h3>{asset.title}</h3><span>{selected === undefined ? storyText("待生成", "Pending") : storyText("已生成", "Generated")}</span></div>
        <p className="oh-story-asset-description">{description ?? storyText(`${ASSET_KIND_LABEL[asset.kind]}参考素材`, `${ASSET_KIND_LABEL[asset.kind]} references`)}</p>
        <div className="oh-story-card-actions">{prompt !== undefined && <button type="button" onClick={() => { void props.onCreateJob(asset.id, "image", prompt); }}>{storyText("准备素材", "Prepare asset")}</button>}</div>
        {versions.length > 0 && <VersionStrip targetId={asset.id} versions={versions} selections={props.selections} onSelectionsChange={props.onSelectionsChange} />}
        <details className="oh-story-card-details"><summary>{storyText("制作详情", "Production details")}</summary><p>{asset.id}</p><button type="button" onClick={() => { props.onNavigate({ path: asset.path, offset: asset.offset, id: asset.id }); }}>{storyText("查看原文", "View source")}</button></details>
      </article>;
    })}</div>
    <div className="oh-story-media-library"><header><div><strong>{storyText("项目媒体库", "Project media library")}</strong><span>{library.length}/{props.libraryVersions.length}{storyText(" 项 · 可跨集复用", " items · Reusable across episodes")}</span></div><div><input aria-label={storyText("搜索项目媒体", "Search project media")} value={query} placeholder={storyText("搜索名称或文件", "Search names or files")} onChange={(event) => { setQuery(event.target.value); }} /><select aria-label={storyText("筛选媒体类型", "Filter by media type")} value={kind} onChange={(event) => { setKind(event.target.value as typeof kind); }}><option value="all">{storyText("全部", "All")}</option><option value="image">{storyText("图片", "Image")}</option><option value="video">{storyText("视频", "Video")}</option></select></div></header>
      <p className="oh-story-projection-note">{referenceTarget === undefined ? storyText("先在镜头清单里选中一个镜头，再到这里把已有图片设为补充参考。", "Select a shot in the shot list, then choose an existing image here as an additional reference.") : storyText(`可把下面的图片设为「${targetDisplayName(props.production, referenceTarget)}」的补充参考。`, `Choose an image below as an additional reference for ${targetDisplayName(props.production, referenceTarget)}.`)}{storyText("补充参考只提示 Agent 核对；写进来源条目的「输入参考图」后才会送进生产。", "An additional reference prompts the agent to review it. Production uses it once added to the source entry’s input reference images.")}</p>
      <div className="oh-story-media-library-grid">{library.map((version) => { const selected = referenceTarget !== undefined && (props.manualReferences[referenceTarget] ?? []).includes(version.id); return <article key={version.id}><MediaPreview version={version} /><strong>{targetDisplayName(props.production, version.targetId)}</strong><details><summary>{storyText("文件详情", "File details")}</summary><span title={version.path}>{version.path}</span></details><footer>{version.path !== undefined && <button type="button" onClick={() => { props.onOpenMedia(version.path!); }}>{storyText("打开文件", "Open file")}</button>}{referenceTarget !== undefined && version.kind === "image" && <button type="button" aria-pressed={selected} aria-label={storyText(`${selected ? storyText("取消", "Cancel") : storyText("设为", "Set as")} ${targetDisplayName(props.production, referenceTarget)} 的参考`, `${selected ? storyText("取消", "Cancel") : storyText("设为", "Set as")} reference for ${targetDisplayName(props.production, referenceTarget)}`)} title={storyText("提示 Agent 核对；写进「输入参考图」后才会送进生产", "Ask the agent to review this image and add it to the source entry’s input reference images for production")} onClick={() => { toggleReference(version.id); }}>{selected ? storyText("已设补充参考", "Reference set") : storyText("设为补充参考", "Add as reference")}</button>}</footer></article>; })}</div>
    </div>
  </section>;
}

function TaskBoard({ production, jobs, queue, sessionRunning, onCancel, onRemoveQueued }: {
  readonly production: DramaEpisodeProduction;
  readonly jobs: readonly ProductionJob[];
  readonly queue: readonly ProductionQueueEntry[];
  readonly sessionRunning: boolean;
  readonly onCancel: (job: ProductionJob) => Promise<void>;
  readonly onRemoveQueued: (job: ProductionJob, itemId: string) => Promise<void>;
}) {
  const activeJobId = activeProductionJobId(jobs, queue, sessionRunning);
  return <section className="oh-story-task-board">
    <p className="oh-story-board-hint">{storyText("这里跟踪图片、视频与成片任务。每项都会先给出预览，再由你在右侧对话中确认；语音和音乐也在右侧对话中完成。", "Track image, video and final cut jobs here. Preview each job and confirm it in Chat, where you can also produce speech and music.")}</p>
    {jobs.length === 0 ? <div className="oh-story-production-empty"><strong>{storyText("还没有生成记录", "No generation history yet")}</strong><p>{storyText("从画布、镜头清单或素材页准备画面，确认后的任务会出现在这里。", "Prepare an image on the canvas, shot list or assets page. Confirmed jobs will appear here.")}</p></div> : [...jobs].reverse().map((job) => {
      const queued = queuedItemForJob(job.id, queue);
      const displayStatus = queued === undefined ? STATUS_LABELS[job.status] : storyText("生成队列", "Generation queue");
      return <article key={job.id} data-job-id={job.id} data-status={job.status}><header><strong>{targetDisplayName(production, job.targetId)}</strong><span>{JOB_KIND_LABEL[job.kind]}</span><span>{displayStatus}</span></header><div className="oh-story-task-progress"><i style={{ width: `${String(job.progress)}%` }} /></div><details><summary>{storyText("制作详情", "Production details")}</summary><p>{job.targetId}</p><p>{storyText("任务：", "Task:")}{job.id}</p><p>{job.prompt}</p></details>{job.expectedOutputs > 1 && <small>{job.completedOutputs}/{job.expectedOutputs}{storyText(" 项成果", " results")}</small>}{job.error !== undefined && <div className="oh-story-error">{job.error}</div>}{job.output !== undefined && <MediaPreview version={job.output} />}<footer>{queued !== undefined && (job.status === "awaiting_confirmation" || job.status === "pending" || job.status === "running") && <button type="button" onClick={() => { void onRemoveQueued(job, queued.id); }}>{storyText("从生成队列移除", "Remove from queue")}</button>}{activeJobId === job.id && <button type="button" onClick={() => { void onCancel(job); }}>{storyText("停止当前生成", "Stop current job")}</button>}</footer></article>;
    })}
  </section>;
}

export function SequenceBoard(props: Pick<Props, "jobs" | "sequence" | "versions" | "onSequenceChange"> & { readonly production?: DramaEpisodeProduction; readonly episodeDirectory?: string; readonly onCompose: () => void }) {
  const composing = compositionInFlight(props.jobs);
  const scopedVersions = props.versions.filter((version) => props.episodeDirectory === undefined || mediaBelongsToEpisode(version.path, props.episodeDirectory));
  const issues = sequenceIssues(props.sequence, scopedVersions, props.episodeDirectory); const versionById = new Map(scopedVersions.map((version) => [version.id, version])); const move = (index: number, delta: number) => { const source = props.sequence[index]; const target = props.sequence[index + delta]; if (source !== undefined && target !== undefined) props.onSequenceChange(reorderSequence(props.sequence, index, index + delta)); };
  const chooseSource = (shotId: string, sourceVersionId: string) => {
    props.onSequenceChange(props.sequence.map((item) => item.shotId !== shotId
      ? item
      : sourceVersionId === "" ? { shotId: item.shotId, versionId: item.versionId } : { ...item, sourceVersionId, versionId: sourceVersionId }));
  };
  return <section className="oh-story-sequence"><div className="oh-story-sequence-summary"><strong>{props.sequence.length}{storyText(" 个镜头", " shots")}</strong><span>{props.sequence.length === 0 ? storyText("还没有镜头", "No shots yet") : composing ? storyText("成片任务进行中", "Final cut in progress") : issues.length === 0 ? storyText("已可合成", "Ready to assemble") : storyText(`${String(issues.length)} 个阻塞项`, `${String(issues.length)} blocking issues`)}</span><button type="button" disabled={composing || issues.length > 0 || props.sequence.length < 2} onClick={props.onCompose}>{storyText("合成成片", "Assemble final cut")}</button></div>{issues.length > 0 && <ul className="oh-story-sequence-issues">{issues.slice(0, 3).map((issue) => <li key={issue}>{issue}</li>)}{issues.length > 3 && <li>{storyText("另有 ", "Plus ")}{issues.length - 3}{storyText(" 个阻塞项，请在下方镜头行补齐素材。", " issues. Add missing assets to the shots below.")}</li>}</ul>}<ol>{props.sequence.map((item, index) => { const version = item.versionId === undefined ? undefined : versionById.get(item.versionId); const choices = scopedVersions.filter((candidate) => candidate.path !== undefined && sequenceSourceEligible(item.shotId, candidate)); const explicitMissing = item.sourceVersionId !== undefined && !choices.some((choice) => choice.id === item.sourceVersionId); const shotName = targetDisplayName(props.production, item.shotId); return <li key={item.shotId}><span>{String(index + 1).padStart(2, "0")}</span>{version === undefined ? <div className="oh-story-sequence-missing">{storyText("缺少素材", "Missing assets")}</div> : <MediaPreview version={version} interactive={false} />}<div className="oh-story-sequence-main"><strong title={item.shotId}>{shotName}</strong><select aria-label={storyText(`选择 ${shotName} 成片素材`, `Select final cut asset for ${shotName}`)} value={item.sourceVersionId ?? ""} onChange={(event) => { chooseSource(item.shotId, event.target.value); }}><option value="">{storyText("自动（视频优先）", "Automatic (prefer video)")}</option>{explicitMissing && <option value={item.sourceVersionId} disabled>{storyText("已选素材不可用", "Selected asset unavailable")}</option>}{choices.map((choice) => <option value={choice.id} key={choice.id}>{targetDisplayName(props.production, choice.targetId)} · {choice.kind === "video" ? storyText("视频", "Video") : storyText("静帧", "Still image")} · {choice.path?.split("/").at(-1)}</option>)}</select></div><div className="oh-story-sequence-move"><button type="button" aria-label={storyText(`上移 ${shotName}`, `Move ${shotName} up`)} disabled={index === 0} onClick={() => { move(index, -1); }}>↑</button><button type="button" aria-label={storyText(`下移 ${shotName}`, `Move ${shotName} down`)} disabled={index === props.sequence.length - 1} onClick={() => { move(index, 1); }}>↓</button></div></li>; })}</ol></section>;
}

/** Scroll the card an Agent focus_target selected into view; without it the tab switches but the card stays off-screen. */
function useScrollIntoView(selectedId: string | undefined) {
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => { ref.current?.scrollIntoView({ block: "nearest" }); }, [selectedId]);
  return ref;
}

function MediaStatusBadge({ label, ready }: { readonly label: string; readonly ready: boolean }) {
  return <span data-ready={ready} aria-label={`${label}${ready ? storyText("已生成", "Generated") : storyText("待生成", "Pending")}`}><i aria-hidden="true">{ready ? "✓" : "—"}</i>{label}{ready ? storyText("已生成", "Generated") : storyText("待生成", "Pending")}</span>;
}

function MissingDocument({ document, documentPaths, what, skill, onNavigate }: {
  readonly document: string;
  readonly documentPaths: readonly string[];
  readonly what: string;
  readonly skill: string;
  readonly onNavigate: (target: DramaDocumentTarget) => void;
}) {
  const present = documentPaths.includes(document);
  return <div className="oh-story-production-empty">
    <strong>{storyText("还没有可展示的", "Nothing to show for")}{what}。</strong>
    <p>{present
      ? storyText(`${document} 已存在，但没有解析出条目。请检查二级标题是否为稳定的 ID 形式。`, `${document} exists but has no readable entries. Check that level-two headings contain stable IDs.`)
      : storyText(`本集还没有 ${document}。在右侧 Chat 用 ${skill} 写好这份文档后，这里会自动出现。`, `This episode needs ${document}. Use ${skill} in Chat to create it.`)}</p>
    {present && <button type="button" onClick={() => { onNavigate({ path: document, offset: 0, id: document }); }}>{storyText("打开 ", "Open ")}{document.split("/").at(-1)}</button>}
  </div>;
}

function ReferenceButton({ id, production, onNavigate }: { readonly id: string; readonly production: DramaEpisodeProduction; readonly onNavigate: (target: DramaDocumentTarget) => void }) { const target = production.targets.get(id); const name = targetDisplayName(production, id); return <button type="button" title={id} disabled={target === undefined} onClick={(event) => { event.stopPropagation(); if (target !== undefined) onNavigate(target); }}>{name === id ? storyText("关联原文", "View source") : name}</button>; }
function MediaPreview({ version, interactive = true }: { readonly version: ProductionMediaVersion; readonly interactive?: boolean }) { return version.kind === "image" ? <img className="oh-story-media-preview" src={version.url} alt={version.targetId} loading="lazy" /> : <video className="oh-story-media-preview" src={version.url} controls={interactive} muted={!interactive} preload="metadata" />; }
function VersionStrip({ targetId, versions, selections, onSelectionsChange }: { readonly targetId: string; readonly versions: readonly ProductionMediaVersion[]; readonly selections: Readonly<Record<string, string>>; readonly onSelectionsChange: (value: Record<string, string>) => void }) { const selected = selectedVersionForTarget(targetId, versions, selections)?.id; return <div className="oh-story-version-strip" aria-label={storyText(`${targetId} 成果版本`, `${targetId} versions`)}>{versions.map((version, index) => <button type="button" aria-pressed={version.id === selected} aria-label={storyText(`选择 ${targetId} 版本 ${String(index + 1)}`, `Select ${targetId} version ${String(index + 1)}`)} data-selected={version.id === selected || undefined} key={version.id} onClick={(event) => { event.stopPropagation(); onSelectionsChange({ ...selections, [targetId]: version.id }); }}><MediaPreview version={version} interactive={false} /><span>V{String(index + 1)}</span></button>)}</div>; }
