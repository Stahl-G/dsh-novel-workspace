import { storyText } from "./story-language.js";
import { useEffect } from "react";
import type { GameDocumentEditor } from "./game-documents.js";
import { MarkdownPreview } from "./markdown-preview.js";
import { editVideoNarration, videoCreativeDocuments, videoDocumentTitle, videoRange, type VideoProject } from "./video-workspace-model.js";

interface NarrationRow { readonly index: number; readonly narration: string; readonly start: number; readonly end: number }
function narrationRows(content: string): NarrationRow[] {
  try {
    const value: unknown = JSON.parse(content);
    if (!Array.isArray(value)) return [];
    return value.slice(0, 200).flatMap((row: unknown, index) => typeof row === "object" && row !== null && "narration" in row && typeof row.narration === "string" && "start" in row && typeof row.start === "number" && Number.isFinite(row.start) && "end" in row && typeof row.end === "number" && Number.isFinite(row.end) ? [{ index, narration: row.narration, start: row.start, end: row.end }] : []);
  } catch { return []; }
}

const LABELS: Readonly<Record<string, string>> = {
  get viewer_promise() { return storyText("观众会看到什么", "What viewers will see"); }, get dramatic_question() { return storyText("让人想看下去的疑问", "The question that keeps viewers watching"); }, get pov() { return storyText("从谁的视角讲", "Point of view"); }, get narrative_spine() { return storyText("叙事主线", "Story arc"); }, get spine() { return storyText("叙事主线", "Story arc"); }, get emotional_start() { return storyText("开场情绪", "Opening mood"); }, get emotional_end() { return storyText("结尾情绪", "Closing mood"); }, get ending_aftertaste() { return storyText("留下的余味", "Lasting impression"); }, get director_intent() { return storyText("表达意图", "Creative intent"); }, get beats() { return storyText("故事段落", "Story beats"); }, get title() { return storyText("这一段", "Segment"); }, get description() { return storyText("内容", "Content"); }, get narration_job() { return storyText("解说要做什么", "Purpose of the narration"); }, get audio_owner() { return storyText("让谁来讲", "Speaker"); }, get change() { return storyText("这一段的变化", "What changes"); }, get what_changes() { return storyText("这一段的变化", "What changes"); }, get reason() { return storyText("为什么保留", "Reason to keep it"); }, get visual_choice() { return storyText("画面选择", "Visual choice"); }, get original_anchor() { return storyText("原声依据", "Original audio reference"); }
};
function readableJson(content: string): readonly { readonly label: string; readonly text: string }[] {
  const result: { label: string; text: string }[] = [];
  const walk = (value: unknown, label: string, depth: number): void => {
    if (depth > 5 || result.length >= 100) return;
    if (typeof value === "string" && value.trim() !== "") result.push({ label, text: value });
    else if (Array.isArray(value)) value.slice(0, 50).forEach((item: unknown, i) => { walk(item, `${label} ${String(i + 1)}`, depth + 1); });
    else if (typeof value === "object" && value !== null) Object.entries(value).forEach(([key, item]) => { const title = LABELS[key]; if (title !== undefined) walk(item, title, depth + 1); });
  };
  try { walk(JSON.parse(content) as unknown, storyText("创作内容", "Creative material"), 0); } catch { /* The source editor retains malformed and in-progress documents. */ }
  return result;
}

export function VideoDocuments({ project, editor, onChat }: { readonly project: VideoProject; readonly editor: GameDocumentEditor; readonly onChat: (prompt: string) => void }) {
  const files = [...videoCreativeDocuments(project)];
  const retained = editor.selected;
  if (retained?.startsWith(`${project.root}/`) === true && editor.buffers[retained]?.missing === true && !files.some((file) => file.path === retained)) files.push({ path: retained, version: editor.buffers[retained]?.version ?? "", label: storyText("保留的本地草稿", "Retained local draft"), kind: "script" });
  const selected = files.find((file) => file.path === editor.selected) ?? files[0];
  const path = selected?.path;
  useEffect(() => { if (path !== undefined && path !== editor.selected) editor.onSelect(path); }, [path, editor.selected, editor.onSelect]);
  const buffer = path === undefined ? undefined : editor.buffers[path];
  const dirty = buffer !== undefined && buffer.content !== buffer.saved;
  const source = editor.mode === "source";
  const narration = path?.endsWith("/narration.json") === true;
  const rows = buffer === undefined || !narration ? [] : narrationRows(buffer.content);
  const title = selected === undefined ? storyText("创作文稿", "Documents") : videoDocumentTitle(selected);
  const structured = buffer === undefined || narration ? [] : readableJson(buffer.content);
  return <div className="oh-video-documents oh-game-documents">
    <nav aria-label={storyText("视频创作文稿", "Video documents")}>{files.map((file) => <button type="button" key={file.path} aria-current={file.path === path ? "page" : undefined} onClick={() => { editor.onSelect(file.path); }}><span>{videoDocumentTitle(file)}</span>{editor.buffers[file.path]?.content !== editor.buffers[file.path]?.saved && <i title={storyText("尚未保存", "Unsaved")} />}</button>)}</nav>
    <label className="oh-game-doc-picker">{storyText("创作文稿", "Documents")}<select aria-label={storyText("选择视频创作文稿", "Choose a video document")} value={path ?? ""} onChange={(event) => { editor.onSelect(event.target.value); }}>{files.map((file) => <option key={file.path} value={file.path}>{videoDocumentTitle(file)}</option>)}</select></label>
    <section className="oh-game-document-body">
      <header><div><h2>{title}</h2>{dirty && <span className="oh-game-draft-label">{storyText("改稿草稿 · 尚未保存", "Edited draft · Unsaved")}</span>}</div><div>{buffer !== undefined && buffer.missing !== true && <><button type="button" onClick={() => { editor.onMode(source ? "preview" : "source"); }}>{source ? storyText("阅读文稿", "Read document") : narration && rows.length > 0 ? storyText("编辑解说", "Edit narration") : storyText("编辑原文", "Edit source")}</button>{dirty && <button type="button" disabled={buffer.saving === true} onClick={() => { if (path !== undefined) void editor.onSave(path); }}>{buffer.saving === true ? storyText("正在保存…", "Saving…") : storyText("保存文稿", "Save document")}</button>}</>}<button type="button" onClick={() => { onChat(storyText(`我想继续讨论《${project.title}》的「${title}」。${path === undefined ? "" : storyText(`文稿：${path}。`, `Document: ${path}.`)}请先讨论表达与修改思路。`, `I’d like to discuss ${title} in ${project.title}. ${path === undefined ? "" : storyText(`文稿：${path}。`, `Document: ${path}.`)} Let’s discuss the wording and edits.`)); }}>Chat</button></div></header>
      {path === undefined ? <div className="oh-game-design-empty"><strong>{storyText("先想清楚，怎么讲", "How will you tell the story?")}</strong><p>{storyText("一起讨论观众最想知道什么、哪些画面和原声值得留下。已有文稿会出现在这里。", "Discuss what viewers want to know and which images and sounds to keep. Your documents will appear here.")}</p><button type="button" onClick={() => { onChat(storyText(`我想讨论《${project.title}》的解说方向，先明确故事主线和想保留的原声。`, `I’d like to discuss the story arc and original audio for ${project.title}.`)); }}>{storyText("聊聊解说方向", "Discuss the narration")}</button></div>
        : buffer === undefined ? <div className="oh-game-design-empty" role={editor.errors[path] === undefined ? "status" : "alert"}>{editor.errors[path] ?? storyText("正在读取文稿…", "Loading document…")}{editor.errors[path] !== undefined && <button type="button" onClick={editor.onRetry}>{storyText("重新读取", "Reload")}</button>}</div>
          : <>
            {buffer.error !== undefined && <div className="oh-story-error" role="alert">{buffer.error}</div>}
            {buffer.conflict !== undefined && <div className="oh-story-conflict" role="alert"><p>{buffer.conflict.message}</p>{buffer.conflict.theirs !== undefined && <><button type="button" onClick={() => { editor.onConflict(true); }}>{storyText("保留我的草稿", "Keep my draft")}</button><button type="button" onClick={() => { editor.onConflict(false); }}>{storyText("使用磁盘版本", "Use disk version")}</button></>}</div>}
            {buffer.missing === true ? <div className="oh-game-design-empty"><p>{storyText("文稿已移除，你的草稿仍保留在当前会话。", "This document was removed. Your draft is still available in this session.")}</p><textarea aria-label={storyText(`${path} 本地草稿`, `${path} local draft`)} value={buffer.content} readOnly /><button type="button" onClick={() => { editor.onDiscard(path); }}>{storyText("放弃本地草稿", "Discard local draft")}</button></div>
              : narration && rows.length > 0 ? <div className="oh-video-script-document">{rows.map((row) => <section key={row.index}><header><strong>{storyText(`第 ${String(row.index + 1)} 段`, `Segment ${String(row.index + 1)}`)}</strong><span>{project.narrative?.authoredClock === "output" ? storyText("输出时间", "Output time") : project.narrative?.authoredClock === "source" ? storyText("原片时间", "Source time") : storyText("未确认时间", "Unconfirmed time")} {videoRange(row)}</span></header>{source ? <textarea aria-label={storyText(`第 ${String(row.index + 1)} 段解说`, `Narration for segment ${String(row.index + 1)}`)} value={row.narration} onChange={(event) => { const updated = editVideoNarration(buffer.content, row.index, event.target.value); if (updated !== undefined) editor.onEdit(path, updated); }} /> : <p>{row.narration}</p>}</section>)}</div>
                : source ? <textarea ref={editor.textareaRef} aria-label={path} value={buffer.content} onChange={(event) => { editor.onEdit(path, event.target.value); }} onBlur={editor.onRememberPosition} onSelect={editor.onRememberPosition} onScroll={editor.onRememberPosition} />
                  : path.endsWith(".md") ? <MarkdownPreview content={buffer.content} label={path} />
                    : structured.length > 0 ? <div className="oh-video-readable-plan">{structured.map((item, index) => <section key={index}><h3>{item.label}</h3><p>{item.text}</p></section>)}</div>
                      : path.endsWith(".srt") || path.endsWith(".ass") ? <pre className="oh-game-source">{buffer.content}</pre>
                        : <div className="oh-game-design-empty"><p>{storyText("这份文稿尚没有可整理的创作段落，可以查看原文或带到 Chat 讨论。", "No structured story beats yet. View the source or discuss it in Chat.")}</p><button type="button" onClick={() => { editor.onMode("source"); }}>{storyText("查看原文", "View source")}</button></div>}
            {(source || dirty) && <p className="oh-video-document-note">{storyText("文稿修改后需要继续制作，已有配音与成片保留当前版本。", "Continue production to apply your changes to the voiceover and final cut.")}</p>}
            <details className="oh-game-document-source"><summary>{storyText("文稿来源与原文", "Document source")}</summary><code>{path}</code><pre>{buffer.content}</pre></details>
          </>}
    </section>
  </div>;
}
