import { storyText, useEnglish } from "./story-language.js";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { VideoNarrativeProjection, VideoNarrativeSegment, VideoTimeRange } from "../video-narrative.js";
import type { VideoPreviewAsset } from "../video-project.js";
import type { WorkbenchMode } from "./file-activity.js";
import { CreativeCanvas, type CreativeCanvasState } from "./creative-canvas.js";
import type { GameDocumentEditor } from "./game-documents.js";
import type { GameWorkspaceFile } from "./game-workspace-types.js";
import { VideoDetails } from "./video-details.js";
import { VideoDocuments } from "./video-documents.js";
import { WorkbenchModeTabs } from "./workbench-mode-tabs.js";
import { endpoint, handleTabKey } from "./workbench-ui.js";
import { videoCanvasModel, videoCreativeDocuments, videoDraftText, videoSourceRange, videoRange, videoTime, type VideoCanvasNode, type VideoProject, type VideoWorkspaceTab } from "./video-workspace-model.js";

export type { VideoProject, VideoWorkspaceTab } from "./video-workspace-model.js";
export type { VideoPreviewAsset, VideoArtifactSummary } from "../video-project.js";
export { VideoEnvironmentReport, type VideoPreflight } from "./video-environment.js";

function preferredPreview(project: VideoProject): VideoPreviewAsset | undefined {
  return project.previews.find((item) => item.role === "final") ?? project.previews.find((item) => item.role === "edited") ?? project.previews.find((item) => item.role === "source");
}
function roleLabel(role: VideoPreviewAsset["role"]): string { return { source: "原片", edited: "剪后画面", final: "成片" }[role]; }
function displayRoleLabel(role: VideoPreviewAsset["role"]): string { return { source: storyText("原片", "Source video"), edited: storyText("剪后画面", "Edited video"), final: storyText("成片", "Final cut") }[role]; }
function mediaUrl(sessionId: string, asset: VideoPreviewAsset, revision = 0): string {
  return `${endpoint("media", sessionId, asset.path)}&version=${encodeURIComponent(asset.version)}&reload=${String(revision)}`;
}
function sameAsset(a: VideoPreviewAsset | undefined, b: VideoPreviewAsset | undefined): boolean { return a?.path === b?.path && a?.version === b?.version; }
function EmptyVideo({ project, onChat }: { readonly project?: VideoProject | undefined; readonly onChat: (prompt: string) => void }) {
  return <div className="oh-video-preview-empty"><span aria-hidden>▷</span><strong>{project === undefined ? storyText("把这段故事，讲给更多人听", "Tell this story to a wider audience") : storyText("先看看原片，想想怎么讲", "Watch the source and decide how to tell the story")}</strong><p>{storyText("在 Chat 中提供想处理的视频，一起讨论主线、解说和想保留的原声。", "Share your video in Chat and discuss the story, narration and original audio to keep.")}</p><button type="button" onClick={() => { onChat(project === undefined ? storyText("我想制作一段视频解说，请先和我讨论素材、观众和想讲的故事。", "I’d like to make a video recap. Let’s discuss the source, audience and story.") : storyText(`我想讨论《${project.title}》怎么讲，先看看已有素材和解说想法。`, `Let’s review the source and narration ideas for ${project.title}.`)); }}>{storyText("聊聊解说想法", "Discuss narration ideas")}</button></div>;
}

interface VideoStudioProps {
  readonly sessionId: string;
  readonly projects: readonly VideoProject[];
  readonly files: readonly GameWorkspaceFile[];
  readonly running: boolean;
  readonly projectId: string | undefined;
  readonly tab: VideoWorkspaceTab;
  readonly hidden: boolean;
  readonly paneId: string;
  readonly labelledBy: string;
  readonly onProject: (id: string) => void;
  readonly onTab: (tab: VideoWorkspaceTab) => void;
  readonly onWorkbench: (mode: WorkbenchMode) => void;
  readonly onCollapse: () => void;
  readonly chatOpen: boolean;
  readonly onChatOpen: (visible: boolean) => void;
  readonly onContinueInChat: (prompt: string) => void;
  readonly editor: GameDocumentEditor;
  readonly canvasByProject: Readonly<Record<string, CreativeCanvasState>>;
  readonly onCanvasChange: (id: string, value: CreativeCanvasState) => void;
}

export function VideoStudio(props: VideoStudioProps) {
  const project = props.projects.find((item) => item.id === props.projectId) ?? props.projects[0];
  const [details, setDetails] = useState(false);
  const tabsId = useId();
  useEffect(() => { if (project !== undefined && project.id !== props.projectId) props.onProject(project.id); }, [props.onProject, project, props.projectId]);
  const tabs = ["preview", "canvas", "docs"] as const;
  const labels = { preview: storyText("预览", "Preview"), canvas: storyText("创作画布", "Creative canvas"), docs: storyText("文稿", "Documents") };
  return <main id={props.paneId} className="oh-video-studio" role="tabpanel" aria-labelledby={props.labelledBy} hidden={props.hidden} data-chat-open={props.chatOpen}>
    <header className="oh-video-toolbar">
      <div className="oh-workbench-cluster"><WorkbenchModeTabs className="oh-video-mode-tabs" current="video" onSelect={props.onWorkbench} /><button className="oh-workbench-collapse" type="button" aria-label={storyText("收起创作工作台", "Collapse workspace")} onClick={props.onCollapse}>×</button></div>
      <label className="oh-video-project"><select aria-label={storyText("视频项目", "Video project")} value={project?.id ?? ""} disabled={project === undefined} onChange={(event) => { props.onProject(event.target.value); }}>{props.projects.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      <div className="oh-video-tabs" role="tablist" aria-label={storyText("视频工作台", "Video workspace")}>{tabs.map((item) => <button type="button" role="tab" key={item} id={`${tabsId}-${item}-tab`} aria-controls={`${tabsId}-${item}-panel`} aria-selected={props.tab === item} tabIndex={props.tab === item ? 0 : -1} onKeyDown={(event) => { handleTabKey(event, tabs, props.tab, props.onTab); }} onClick={() => { props.onTab(item); if (item === "canvas") props.onChatOpen(false); }}>{labels[item]}</button>)}</div>
      <div className="oh-video-workspace-actions"><button className="oh-video-chat-toggle" type="button" aria-pressed={props.chatOpen} onClick={() => { props.onChatOpen(!props.chatOpen); }}>Chat</button><button type="button" onClick={() => { setDetails(true); }}>{storyText("制作详情", "Production details")}</button></div>
    </header>
    {project === undefined ? <EmptyVideo onChat={props.onContinueInChat} /> : <VideoWorkspace key={project.id} {...props} project={project} tabsId={tabsId} />}
    {details && <VideoDetails key={project?.id ?? "empty"} sessionId={props.sessionId} project={project} onClose={() => { setDetails(false); }} />}
  </main>;
}

interface LoadedPreview { readonly asset: VideoPreviewAsset; readonly narrative?: VideoNarrativeProjection | undefined; readonly narrationPath?: string | undefined; readonly narrationVersion?: string | undefined }
interface SeekRequest { readonly role: VideoPreviewAsset["role"]; readonly time: number; readonly range?: VideoTimeRange | undefined }
function snapshot(project: VideoProject, asset: VideoPreviewAsset): LoadedPreview { return { asset, narrative: project.narrative, narrationPath: project.narrationPath, narrationVersion: project.narrationVersion }; }

function VideoWorkspace(props: VideoStudioProps & { readonly project: VideoProject; readonly tabsId: string }) {
  const { project, sessionId } = props;
  const initial = preferredPreview(project);
  const [loaded, setLoaded] = useState<LoadedPreview | undefined>(() => initial === undefined ? undefined : snapshot(project, initial));
  const [revision, setRevision] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const [currentTime, setCurrentTime] = useState(0);
  const [showScript, setShowScript] = useState(false);
  const [scriptCollapsed, setScriptCollapsed] = useState(false);
  const [range, setRange] = useState<VideoTimeRange>();
  const [notice, setNotice] = useState<string>();
  const [exporting, setExporting] = useState(false);
  const acknowledgedRoles = useRef(new Set(project.previews.map((asset) => asset.role)));
  const discovered = [...project.previews].reverse().find((asset) => !acknowledgedRoles.current.has(asset.role) && asset.role !== "source");
  const video = useRef<HTMLVideoElement>(null);
  const roleTimes = useRef<Partial<Record<VideoPreviewAsset["role"], number>>>({});
  const scriptList = useRef<HTMLDivElement>(null);
  const scriptScrolledAt = useRef(0);
  const playerShell = useRef<HTMLDivElement>(null);
  const pendingSeek = useRef<SeekRequest | undefined>(undefined);
  const currentAsset = project.previews.find((asset) => asset.role === loaded?.asset.role);
  const pending = loaded !== undefined && currentAsset !== undefined && !sameAsset(loaded.asset, currentAsset);
  const loadedSegments = loaded?.narrative?.segments ?? [];
  const narrative = loaded?.narrative;
  const canvas = props.canvasByProject[project.id] ?? { positions: {} };
  const draftContent = project.narrationPath === undefined ? undefined : props.editor.buffers[project.narrationPath]?.content;
  const loadedDraft = loaded?.narrationPath === undefined ? undefined : props.editor.buffers[loaded.narrationPath]?.content;
  const english = useEnglish();
  const canvasModel = useMemo(() => {
    const model = videoCanvasModel(project, project.narrative, props.files);
    return { ...model, nodes: model.nodes.map((node) => node.segment === undefined ? node : { ...node, excerpt: videoDraftText(node.segment, draftContent) }) };
  }, [project, draftContent, props.files, english]);
  const active = !props.hidden && props.tab === "preview";
  useEffect(() => {
    if (!active || selectedId === undefined || video.current?.paused !== false || performance.now() - scriptScrolledAt.current < 4000) return;
    const list = scriptList.current;
    const row = Array.from(list?.querySelectorAll<HTMLElement>("[data-segment-id]") ?? []).find((item) => item.dataset.segmentId === selectedId);
    if (list === null || row === undefined) return;
    const bounds = list.getBoundingClientRect(), rect = row.getBoundingClientRect();
    if (rect.top < bounds.top || rect.bottom > bounds.bottom) list.scrollTo({ top: list.scrollTop + rect.top - bounds.top - 12, behavior: globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }, [active, selectedId]);
  useEffect(() => { if (!active) { video.current?.pause(); setShowScript(false); } }, [active]);
  useEffect(() => { if (props.chatOpen) setShowScript(false); }, [props.chatOpen]);
  useEffect(() => { if (!showScript) return; const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setShowScript(false); }; globalThis.addEventListener("keydown", escape); return () => { globalThis.removeEventListener("keydown", escape); }; }, [showScript]);
  useEffect(() => { if (loaded === undefined && initial !== undefined) setLoaded(snapshot(project, initial)); }, [initial, loaded, project]);
  const load = (asset: VideoPreviewAsset, seek?: SeekRequest): void => {
    if (loaded !== undefined) roleTimes.current[loaded.asset.role] = video.current?.currentTime ?? currentTime;
    video.current?.pause();
    acknowledgedRoles.current.add(asset.role);
    pendingSeek.current = seek;
    setLoaded(snapshot(project, asset)); setReady(false); setError(false); setCurrentTime(0); setRange(seek?.range); setNotice(undefined); setRevision((value) => value + 1);
  };
  const seekLoaded = (request: SeekRequest): void => {
    const element = video.current;
    if (element === null || element.readyState === 0) { pendingSeek.current = request; return; }
    if (request.time >= element.duration) { setNotice(storyText("这段文稿超出当前视频范围，可以先核对文稿或载入新版。", "This passage is outside the video range. Check the script or load a newer version.")); return; }
    element.currentTime = Math.max(0, request.time); setRange(request.range); setNotice(undefined);
  };
  const requestSeek = (request: SeekRequest): void => {
    const asset = project.previews.find((item) => item.role === request.role);
    if (asset === undefined) { setNotice(storyText("这份视频还没有准备好，先继续核对文稿。", "This video is still being prepared. You can review the script in the meantime.")); return; }
    props.onTab("preview"); setShowScript(false);
    if (loaded?.asset.role === request.role) seekLoaded(request);
    else load(asset, request);
  };
  const canSource = (segment: VideoNarrativeSegment): boolean => narrative?.authoredClock !== "unknown" && videoSourceRange(project, segment, props.files) !== undefined;
  const switchPreview = (asset: VideoPreviewAsset): void => {
    if (asset.role === loaded?.asset.role) return;
    const time = video.current?.currentTime ?? 0;
    let target = roleTimes.current[asset.role] ?? 0;
    let mapped = false;
    if (asset.role !== "source" && loaded?.asset.role !== "source") { target = time; mapped = true; }
    else if (asset.role === "source") {
      const paragraph = loadedSegments.find((item) => time >= item.output.start && time < item.output.end && canSource(item));
      const original = paragraph?.sourceRanges[0];
      if (paragraph !== undefined && original !== undefined) { target = original.start + (time - paragraph.output.start) * (original.end - original.start) / (paragraph.output.end - paragraph.output.start); mapped = true; }
    } else {
      const paragraph = loadedSegments.find((item) => canSource(item) && item.sourceRanges.some((span) => time >= span.start && time < span.end));
      const original = paragraph?.sourceRanges[0];
      if (paragraph !== undefined && original !== undefined) { target = paragraph.output.start + (time - original.start) * (paragraph.output.end - paragraph.output.start) / (original.end - original.start); mapped = true; }
    }
    load(asset, { role: asset.role, time: target });
    if (!mapped) setNotice(target > 0 ? storyText("当前片段没有可靠对应，已回到这份视频上次的位置。", "No matching segment found. Returned to the last position in this video.") : storyText("当前片段没有可靠对应，可以从这份视频开头核对。", "No matching segment found. Review from the beginning of this video."));
  };
  const canOutput = (segment: VideoNarrativeSegment): boolean => narrative?.authoredClock !== "unknown" && narrative !== undefined && (project.previews.some((asset) => asset.role !== "source") || canSource(segment));
  const locate = (segment: VideoNarrativeSegment, source = false): void => {
    setSelectedId(segment.id);
    if (source) { const original = segment.sourceRanges[0]; if (original !== undefined && canSource(segment)) requestSeek({ role: "source", time: original.start, range: original }); return; }
    const role = loaded?.asset.role === "edited" ? "edited" : project.previews.some((asset) => asset.role === "final") ? "final" : project.previews.some((asset) => asset.role === "edited") ? "edited" : "source";
    const span = role === "source" ? segment.sourceRanges[0] : segment.output;
    if (span !== undefined && canOutput(segment)) requestSeek({ role, time: span.start });
  };
  const openDocument = (path?: string): void => {
    const next = path ?? project.narrationPath ?? videoCreativeDocuments(project)[0]?.path;
    if (next !== undefined) props.editor.onSelect(next);
    props.editor.onMode("preview"); props.onTab("docs");
  };
  const discuss = (segment?: VideoNarrativeSegment): void => {
    video.current?.pause();
    const role = loaded?.asset.role;
    const context = segment === undefined ? storyText(`当前${role === undefined ? storyText("预览", "Preview") : displayRoleLabel(role)} ${videoTime(currentTime)}`, `Current ${role === undefined ? storyText("预览", "Preview") : displayRoleLabel(role)} at ${videoTime(currentTime)}`) : storyText(`${segment.kind === "original" ? storyText("原声", "Original audio") : storyText("解说段落", "Narration segment")}，输出 ${videoRange(segment.output)}${segment.sourceRanges.length === 0 ? "" : storyText(`；原片 ${segment.sourceRanges.map(videoRange).join("、")}`, `; source ${segment.sourceRanges.map(videoRange).join("、")}`)}\n文稿：${videoDraftText(segment, loadedDraft) ?? storyText("保留原片声音", "Keep original audio")}`, `${segment.kind === "original" ? storyText("原声", "Original audio") : storyText("解说段落", "Narration segment")}, output ${videoRange(segment.output)}${segment.sourceRanges.length === 0 ? "" : storyText(`；原片 ${segment.sourceRanges.map(videoRange).join("、")}`, `; source ${segment.sourceRanges.map(videoRange).join("、")}`)}\nScript: ${videoDraftText(segment, loadedDraft) ?? storyText("保留原片声音", "Keep original audio")}`);
    props.onContinueInChat(storyText(`我想调整《${project.title}》的${context}。\n${loaded === undefined ? "" : storyText(`正在预览：${loaded.asset.path}，版本 ${loaded.asset.version}。\n`, `Previewing ${loaded.asset.path}, version ${loaded.asset.version}.\n`)}请先讨论画面、解说与声音的修改思路。`, `I’d like to adjust ${context} in ${project.title}.\n${loaded === undefined ? "" : storyText(`正在预览：${loaded.asset.path}，版本 ${loaded.asset.version}。\n`, `Previewing ${loaded.asset.path}, version ${loaded.asset.version}.\n`)}Let’s discuss the visuals, narration and audio.`));
  };
  const onNodeOpen = (node: VideoCanvasNode): void => {
    if (node.segment !== undefined) {
      if (project.narrative?.authoredClock === "unknown") { openDocument(); return; }
      props.onTab("preview");
      if (pending || (project.narrationVersion !== loaded?.narrationVersion && !loadedSegments.some((segment) => segment.id === node.segment?.id && segment.output.start === node.segment.output.start && segment.output.end === node.segment.output.end))) { setNotice(storyText("文稿或视频已有更新。先载入新版本，再核对这段内容；当前播放保持原样。", "The script or video has changed. Load the new version to review this segment. Playback will continue.")); return; }
      const existing = loadedSegments.find((segment) => segment.id === node.segment?.id);
      if (existing !== undefined) locate(existing, loaded?.asset.role === "source" && canSource(existing));
      else setNotice(storyText("先在文稿里核对这段的时间，再继续定位。", "Check this segment’s time in the script first."));
    } else if (node.id === "source") requestSeek({ role: "source", time: 0 });
    else if (node.id === "preview") { const asset = preferredPreview(project); if (asset !== undefined && asset.role !== loaded?.asset.role) requestSeek({ role: asset.role, time: roleTimes.current[asset.role] ?? 0 }); else props.onTab("preview"); }
    else openDocument(node.path);
  };
  const downloadSubtitles = async (): Promise<void> => {
    const file = project.artifacts.find((item) => item.path.endsWith("/subtitles.srt"));
    if (file === undefined) return;
    setExporting(true);
    try {
      const response = await fetch(endpoint("file", sessionId, file.path));
      const payload = await response.json() as { readonly content?: string; readonly error?: string };
      if (!response.ok || payload.content === undefined) throw new Error(payload.error ?? storyText("字幕暂时无法导出", "Could not export subtitles"));
      const url = URL.createObjectURL(new Blob([payload.content], { type: "application/x-subrip;charset=utf-8" }));
      const link = document.createElement("a"); link.href = url; link.download = `${project.title}.srt`; link.click(); globalThis.setTimeout(() => { URL.revokeObjectURL(url); }, 1000);
    } catch (reason) { setNotice(reason instanceof Error ? reason.message : String(reason)); }
    finally { setExporting(false); }
  };
  const renderSegment = (segment: VideoNarrativeSegment, index: number) => <article className="oh-video-script-segment" key={segment.id} data-segment-id={segment.id} data-selected={selectedId === segment.id} data-kind={segment.kind}>
    <button className="oh-video-segment-jump" type="button" disabled={!canOutput(segment)} onClick={() => { locate(segment); }}><span>{segment.kind === "original" ? storyText("保留原声", "Keep original audio") : storyText(`解说 ${String((segment.index ?? index) + 1).padStart(2, "0")}`, `Narration ${String((segment.index ?? index) + 1).padStart(2, "0")}`)}<small>{narrative?.authoredClock === "unknown" ? storyText("文稿时间", "Script time") : storyText("输出", "Output")} {videoRange(segment.output)}</small></span><p>{videoDraftText(segment, loadedDraft) ?? storyText("听一听原片里值得留下的声音。", "Listen for original audio worth keeping.")}{videoDraftText(segment, loadedDraft) !== segment.text && <small className="oh-video-draft-wording">{storyText("改稿文案 · 配音未更新", "Revised wording · Voiceover pending")}</small>}</p></button>
    <footer>{canSource(segment) ? <button type="button" onClick={() => { locate(segment, true); }}>{storyText("原片 ", "Source video ")}{videoRange(segment.sourceRanges[0]!)}</button> : <span>{segment.sourceRanges.length > 1 ? storyText("对应多段原片", "Multiple source segments") : storyText("原片对应待核对", "Check source alignment")}</span>}<div>{segment.kind === "narration" && <button type="button" onClick={() => { openDocument(loaded?.narrationPath); props.editor.onMode("source"); }}>{storyText("改稿", "Edit script")}</button>}<button type="button" aria-label={storyText(`讨论第 ${String(index + 1)} 段`, `Discuss segment ${String(index + 1)}`)} onClick={() => { discuss(segment); }}>Chat</button></div></footer>
  </article>;
  return <div className="oh-video-panels">
    <section role="tabpanel" id={`${props.tabsId}-preview-panel`} aria-labelledby={`${props.tabsId}-preview-tab`} hidden={props.tab !== "preview"}>
      <div className="oh-video-preview-layout" data-script-open={showScript} data-script-collapsed={scriptCollapsed || loaded === undefined}>
        <div className="oh-video-preview-main">
          {loaded === undefined ? <EmptyVideo project={project} onChat={props.onContinueInChat} /> : <div ref={playerShell} className="oh-video-preview-shell" data-state={error ? "error" : props.running ? "building" : ready ? "ready" : "loading"}>
            <div className="oh-video-stagebar"><div className="oh-video-version-tabs" role="tablist" aria-label={storyText("预览版本", "Preview version")}>{project.previews.map((asset) => <button type="button" role="tab" key={asset.role} aria-selected={asset.role === loaded.asset.role} tabIndex={asset.role === loaded.asset.role ? 0 : -1} onClick={() => { switchPreview(asset); }} onKeyDown={(event) => { handleTabKey(event, project.previews.map((item) => item.role), loaded.asset.role, (role) => { const next = project.previews.find((item) => item.role === role); if (next !== undefined) switchPreview(next); }); }}>{displayRoleLabel(asset.role)}</button>)}</div><div className="oh-video-preview-actions"><button className="oh-video-context-action" type="button" aria-expanded={showScript || (!props.chatOpen && !scriptCollapsed && (playerShell.current?.closest(".oh-video-studio")?.clientWidth ?? 0) > 800)} onClick={() => { if (props.chatOpen || (playerShell.current?.closest(".oh-video-studio")?.clientWidth ?? 0) <= 800) setShowScript((value) => !value); else setScriptCollapsed((value) => !value); }}>{storyText("解说稿", "Narration script")}</button><button className="oh-video-context-action" type="button" onClick={() => { discuss(); }}>{storyText("讨论当前画面", "Discuss current frame")}</button><a href={mediaUrl(sessionId, loaded.asset, revision)} download={`${project.title}-${roleLabel(loaded.asset.role)}.${loaded.asset.path.split(".").at(-1) ?? "mp4"}`}>{storyText("导出视频", "Export video")}</a><button type="button" aria-label={storyText("全屏预览", "Fullscreen preview")} onClick={() => { void playerShell.current?.requestFullscreen().catch(() => { setNotice(storyText("当前环境暂不支持全屏，可以在新窗口打开视频。", "Fullscreen is unavailable. Open the video in a new window.")); }); }}>⛶</button></div></div>
            <div className="oh-video-player-stage"><video key={`${loaded.asset.path}:${loaded.asset.version}:${String(revision)}`} ref={video} src={mediaUrl(sessionId, loaded.asset, revision)} controls preload="metadata" playsInline onLoadedMetadata={() => { setReady(true); setError(false); const request = pendingSeek.current; pendingSeek.current = undefined; if (request !== undefined) seekLoaded(request); }} onError={() => { setError(true); setReady(false); }} onTimeUpdate={() => { const element = video.current; if (element === null) return; setCurrentTime(element.currentTime); if (range !== undefined && element.currentTime >= range.end) { element.pause(); setRange(undefined); } if (loaded.asset.role !== "source") { const paragraph = loadedSegments.find((item) => element.currentTime >= item.output.start && element.currentTime < item.output.end); if (paragraph !== undefined) setSelectedId(paragraph.id); } else { const matches = loadedSegments.filter((item) => canSource(item) && item.sourceRanges.some((span) => element.currentTime >= span.start && element.currentTime < span.end)); if (matches.length === 1) setSelectedId(matches[0]?.id); } }} />{error && <div className="oh-video-media-error" role="alert"><strong>{storyText("暂时无法播放这段视频", "Unable to play this video")}</strong><button type="button" onClick={() => { load(loaded.asset); }}>{storyText("重新读取视频", "Reload video")}</button><a href={mediaUrl(sessionId, loaded.asset, revision)} target="_blank" rel="noreferrer">{storyText("在新窗口打开", "Open in new window")}</a></div>}</div>
            <div role="status">{(props.running || range !== undefined) && <div className="oh-video-player-caption"><span>{range === undefined ? "" : storyText(`核对 ${videoRange(range)}`, `Review ${videoRange(range)}`)}</span><span>{props.running ? storyText("正在继续制作 · 当前视频保留", "Production in progress · Current video retained") : ""}</span></div>}</div>
          </div>}
          {loaded !== undefined && currentAsset === undefined && <p className="oh-video-notice" role="status">{storyText("当前视频已从项目移除，已打开的画面保留；可以选择其他视频继续核对。", "This video was removed from the project. The current frame is retained. Choose another video to continue.")}</p>}
          {(pending || discovered !== undefined) && <div className="oh-video-version-notice" role="status"><div><strong>{storyText("新版本已准备好", "New version ready")}</strong><span>{storyText("当前视频保留，准备好后再载入。", "Your current video stays open until you load the update.")}</span></div><button type="button" onClick={() => { const next = pending ? currentAsset : discovered; if (next !== undefined) load(next); }}>{storyText("载入新版本", "Load new version")}</button></div>}
          {notice !== undefined && <p className="oh-video-notice" role="status">{notice}</p>}
        </div>
        {loaded !== undefined && <aside className="oh-video-script-panel" aria-label={storyText("分段解说稿", "Narration by segment")}><header><h3>{storyText("解说稿 ", "Narration script ")}<small>{loadedSegments.length > 0 ? storyText(`${String(loadedSegments.length)} 段`, `${String(loadedSegments.length)} segments`) : ""}</small></h3><button type="button" aria-label={storyText("收起解说稿", "Collapse narration script")} onClick={() => { setShowScript(false); setScriptCollapsed(true); }}>×</button></header><div ref={scriptList} className="oh-video-segment-list" onWheel={() => { scriptScrolledAt.current = performance.now(); }} onTouchMove={() => { scriptScrolledAt.current = performance.now(); }}>{loadedSegments.length > 0 ? loadedSegments.map(renderSegment) : <div className="oh-video-script-empty"><button type="button" onClick={() => { props.onContinueInChat(storyText(`我想讨论《${project.title}》的解说方向，请先梳理主线和原声。`, `Let’s discuss the story arc and original audio for ${project.title}.`)); }}>{storyText("聊聊解说方向", "Discuss the narration")}</button></div>}</div></aside>}
      </div>
    </section>
    <section role="tabpanel" id={`${props.tabsId}-canvas-panel`} aria-labelledby={`${props.tabsId}-canvas-tab`} hidden={props.tab !== "canvas"}><CreativeCanvas<VideoCanvasNode> nodes={canvasModel.nodes} edges={canvasModel.edges} state={canvas} onChange={(value) => { props.onCanvasChange(project.id, value); }} ariaLabel={storyText("视频创作无限画布", "Video creation canvas")} helpText={storyText("拖动空白处平移 · 滚轮缩放 · 双击打开内容", "Drag the background to pan · Scroll to zoom · Double-click to open")} empty={{ title: storyText("先从想讲的故事开始", "Start with the story you want to tell"), description: storyText("和 AI 讨论主线，已有文稿和媒体会出现在这里。", "Discuss the story with AI. Your documents and media will appear here."), actionLabel: storyText("聊聊解说想法", "Discuss narration ideas"), onAction: () => { props.onContinueInChat(storyText(`我想讨论《${project.title}》的故事主线和解说方向。`, `Let’s discuss the story arc and narration for ${project.title}.`)); } }} onOpen={onNodeOpen} onContinueInChat={(node) => { if (node.segment !== undefined) discuss(node.segment); else props.onContinueInChat(storyText(`我想继续调整《${project.title}》的「${node.title}」。${node.path === undefined ? "" : storyText(`内容：${node.path}。`, `Content: ${node.path}.`)}请先讨论思路。`, `I’d like to revise ${node.title} in ${project.title}. ${node.path === undefined ? "" : storyText(`内容：${node.path}。`, `Content: ${node.path}.`)} Let’s discuss ideas first.`)); }} renderNodeMedia={(node) => { const asset = node.id === "source" ? project.previews.find((item) => item.role === "source") : node.id === "preview" ? preferredPreview(project) : undefined; return asset === undefined || props.tab !== "canvas" ? null : <video className="oh-video-canvas-thumbnail" src={mediaUrl(sessionId, asset)} preload="metadata" muted playsInline tabIndex={-1} aria-hidden />; }} renderNodeActions={(node) => <button type="button" onClick={() => { onNodeOpen(node); }}>{node.segment !== undefined ? project.narrative?.authoredClock === "unknown" ? storyText("打开文稿", "Open document") : storyText("定位这段", "Locate segment") : node.id === "source" ? storyText("看原片", "Watch source") : node.id === "preview" ? storyText("回到预览", "Back to preview") : storyText("打开文稿", "Open document")}</button>} renderContextActions={(node) => <><button type="button" onClick={() => { onNodeOpen(node); }}>{node.segment === undefined ? storyText("打开内容", "Open content") : storyText("定位这段", "Locate segment")}</button>{node.segment !== undefined && <button type="button" onClick={() => { openDocument(); }}>{storyText("打开文稿", "Open document")}</button>}</>} /></section>
    <section role="tabpanel" id={`${props.tabsId}-docs-panel`} aria-labelledby={`${props.tabsId}-docs-tab`} hidden={props.tab !== "docs"}>{!props.hidden && props.tab === "docs" && <VideoDocuments project={project} editor={props.editor} onChat={props.onContinueInChat} />}<div className="oh-video-document-export">{project.artifacts.some((artifact) => artifact.path.endsWith("/subtitles.srt")) && <button type="button" disabled={exporting} onClick={() => { void downloadSubtitles(); }}>{exporting ? storyText("正在导出…", "Exporting…") : storyText("导出项目字幕", "Export subtitles")}</button>}</div></section>
  </div>;
}
