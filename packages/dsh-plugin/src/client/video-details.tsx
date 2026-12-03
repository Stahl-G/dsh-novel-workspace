import { storyText } from "./story-language.js";
import { useEffect, useRef, useState } from "react";
import { endpoint } from "./workbench-ui.js";
import { VideoEnvironment } from "./video-environment.js";
import type { VideoProject } from "./video-workspace-model.js";

const recordTitles: Readonly<Record<string, string>> = {
  "recap_run_manifest.json": "Run manifest",
  "recap_phase.json": "Phase ledger",
  "agent_narration_brief.md": "Narration brief",
  "recap_story_plan.json": "Story plan",
  "production_reference.json": "Production references",
  "reference_measurements.json": "Reference measurements",
  "reference_breakdown.json": "Reference breakdown",
  "visual_audio_board.json": "Visual and audio plan",
  "clip_plan.json": "Edit plan",
  "clip_plan_validated.json": "Validated edit plan",
  "narration.json": "Narration",
  "narration_lint.json": "Narration checks",
  "packaging_plan.json": "Packaging plan",
  "promo_copy.json": "Promotional copy",
  "sfx_plan.json": "Sound effects plan",
  "original_subtitles.json": "Original subtitles",
  "timeline.json": "Final cut timeline",
  "assembly_manifest.json": "Assembly manifest",
  "assembly_qc.json": "Assembly quality check",
  "final_qc.json": "Final quality check",
  "final_qc.md": "Final quality report",
  "shot_review.json": "Shot review",
  "delivery_qc.json": "Delivery quality check",
  "cut_delivery_qc.json": "Edited video quality check",
  "recap_project.json": "Project binding",
  "resource_lock.json": "Resource lock",
  "subtitles.srt": "SRT subtitles",
  "subtitles.ass": "ASS subtitles"
};

export function VideoDetails({ project, sessionId, onClose }: { readonly project?: VideoProject | undefined; readonly sessionId: string; readonly onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState(project?.artifacts[0]?.path);
  const artifact = project?.artifacts.find((item) => item.path === selected);
  const [content, setContent] = useState<string>();
  const [error, setError] = useState<string>();
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    if (artifact === undefined) return;
    const controller = new AbortController();
    setContent(undefined); setError(undefined);
    void fetch(endpoint("file", sessionId, artifact.path), { signal: controller.signal }).then(async (response) => {
      const payload = await response.json() as { readonly content?: string; readonly error?: string };
      if (!response.ok) throw new Error(payload.error ?? storyText("暂时无法读取制作记录", "Could not load production history"));
      if (!controller.signal.aborted) setContent(payload.content);
    }).catch((reason: unknown) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { controller.abort(); };
  }, [artifact?.path, artifact?.version, sessionId]);
  return <dialog ref={dialog} className="oh-video-details" aria-label={storyText("视频制作详情", "Video production details")} onClose={onClose}>
    <header><h2>{storyText("制作详情", "Production details")}</h2><button type="button" onClick={() => { dialog.current?.close(); }}>{storyText("关闭", "Close")}</button></header>
    <details><summary>{storyText("运行环境", "Environment")}</summary><VideoEnvironment sessionId={sessionId} /></details>
    {project !== undefined && <><label>{storyText("制作记录", "Production history")}<select aria-label={storyText("制作记录", "Production history")} value={selected ?? ""} onChange={(event) => { setSelected(event.target.value); }}>{project.artifacts.map((item) => <option key={item.path} value={item.path}>{storyText(item.label, recordTitles[item.path.split("/").at(-1) ?? ""] ?? item.label)}</option>)}</select></label>{artifact !== undefined && <><small>{artifact.path}</small>{error !== undefined ? <p role="alert">{error}</p> : <pre>{content ?? storyText("正在读取制作记录…", "Loading production history…")}</pre>}</>}</>}
  </dialog>;
}
