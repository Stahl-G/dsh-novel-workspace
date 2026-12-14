import { storyText } from "./story-language.js";
import type { RefObject } from "react";
import { KNOWN_CREATIVE_DOCUMENTS } from "./game-canvas-model.js";
import { MarkdownPreview } from "./markdown-preview.js";
import type { GameDocumentBuffer, GameProject, GameWorkspaceFile } from "./game-workspace-types.js";

export interface GameDocumentEditor {
  readonly selected: string | undefined;
  readonly buffers: Readonly<Record<string, GameDocumentBuffer>>;
  readonly mode: "preview" | "source" | "production";
  readonly textareaRef: RefObject<HTMLTextAreaElement | null>;
  readonly errors: Readonly<Record<string, string>>;
  readonly onSelect: (path: string) => void;
  readonly onEdit: (path: string, content: string) => void;
  readonly onSave: (path: string) => Promise<void>;
  readonly onMode: (mode: "preview" | "source") => void;
  readonly onConflict: (keepLocal: boolean) => void;
  readonly onDiscard: (path: string) => void;
  readonly onRememberPosition: () => void;
  readonly onRetry: () => void;
}

export function GameDocuments({ project, files, editor, onChat }: {
  readonly project: GameProject;
  readonly files: readonly GameWorkspaceFile[];
  readonly editor: GameDocumentEditor;
  readonly onChat: (prompt: string) => void;
}) {
  const available = files.filter((file) => file.kind === "text" && file.path.startsWith(`${project.root}/`));
  const creative = KNOWN_CREATIVE_DOCUMENTS.flatMap(({ relativePath, title }) => {
    const file = available.find((item) => item.path === `${project.root}/${relativePath}`);
    return file === undefined ? [] : [{ ...file, title }];
  });
  const other = available.filter((file) => !creative.some((item) => item.path === file.path));
  const selected = editor.selected?.startsWith(`${project.root}/`) === true && (available.some((file) => file.path === editor.selected) || editor.buffers[editor.selected] !== undefined)
    ? editor.selected : creative[0]?.path ?? available[0]?.path;
  const buffer = selected === undefined ? undefined : editor.buffers[selected];
  const title = creative.find((file) => file.path === selected)?.title ?? selected?.split("/").at(-1) ?? storyText("创作文稿", "Design documents");
  const dirty = buffer !== undefined && buffer.content !== buffer.saved;
  const source = editor.mode === "source";
  const navButton = (file: GameWorkspaceFile, label: string) => <button type="button" key={file.path} aria-label={file.path} title={file.path} aria-current={file.path === selected ? "page" : undefined} onClick={() => { editor.onSelect(file.path); }}><span>{label}</span>{editor.buffers[file.path] !== undefined && editor.buffers[file.path]?.content !== editor.buffers[file.path]?.saved && <i title={storyText("尚未保存", "Unsaved")} />}</button>;
  return <div className="oh-game-documents">
    <nav aria-label={storyText("游戏创作文稿", "Game design documents")}>{creative.map((file) => navButton(file, file.title))}{other.length > 0 && <details open={other.some((file) => file.path === selected)}><summary>{storyText("更多项目文件", "More project files")}</summary>{other.map((file) => navButton(file, file.path.slice(project.root.length + 1)))}</details>}</nav>
    <label className="oh-game-doc-picker">{storyText("创作文稿", "Design documents")}<select aria-label={storyText("选择游戏创作文稿", "Choose a design document")} value={selected ?? ""} onChange={(event) => { editor.onSelect(event.target.value); }}>{available.map((file) => <option key={file.path} value={file.path}>{creative.find((item) => item.path === file.path)?.title ?? file.path.slice(project.root.length + 1)}</option>)}</select></label>
    <section className="oh-game-document-body">
      <header><div><h2>{title}</h2>{dirty && <span className="oh-game-draft-label">{storyText("本地草稿 · 尚未保存", "Local draft · Unsaved")}</span>}</div><div>{buffer !== undefined && buffer.missing !== true && <><button type="button" onClick={() => { editor.onMode(source ? "preview" : "source"); }}>{source ? storyText("阅读文稿", "Read document") : storyText("编辑文稿", "Edit document")}</button>{dirty && <button type="button" disabled={buffer.saving === true} onClick={() => { if (selected !== undefined) void editor.onSave(selected); }}>{buffer.saving === true ? storyText("正在保存…", "Saving…") : storyText("保存文稿", "Save document")}</button>}</>}<button type="button" aria-label={storyText("讨论这份文稿", "Discuss this document")} onClick={() => { onChat(storyText(`我想讨论「${title}」这份创作设定。${selected === undefined ? "" : storyText(`文稿：${selected}`, `Document: ${selected}`)} 请先和我讨论思路。`, `I’d like to discuss the design document “${title}”. ${selected === undefined ? "" : storyText(`文稿：${selected}`, `Document: ${selected}`)} Let’s talk through the idea first.`)); }}>Chat</button></div></header>
      {selected === undefined ? <div className="oh-game-design-empty"><strong>{storyText("把想法留在文稿里", "Write down your ideas")}</strong><p>{storyText("先和 AI 讨论故事、玩法和美术方向，已有的创作内容会出现在这里。", "Discuss story, gameplay and art direction with AI. Your design documents will appear here.")}</p><button type="button" onClick={() => { onChat(storyText("我想先梳理这个游戏的故事、核心玩法和美术方向，请和我讨论思路。", "I’d like to discuss the story, core gameplay and art direction first.")); }}>{storyText("和 AI 讨论创作设定", "Discuss game design")}</button></div>
        : buffer === undefined ? <div className="oh-game-design-empty" role={editor.errors[selected] === undefined ? "status" : "alert"}>{editor.errors[selected] ?? storyText("正在读取创作文稿…", "Loading design document…")}{editor.errors[selected] !== undefined && <button type="button" onClick={editor.onRetry}>{storyText("重新读取", "Reload")}</button>}</div>
          : <>
            {buffer.error !== undefined && <div className="oh-story-error" role="alert">{buffer.error}</div>}
            {buffer.conflict !== undefined && <div className="oh-story-conflict" role="alert"><p>{buffer.conflict.message}</p>{buffer.conflict.theirs !== undefined && <><button type="button" onClick={() => { editor.onConflict(true); }}>{storyText("保留我的草稿", "Keep my draft")}</button><button type="button" onClick={() => { editor.onConflict(false); }}>{storyText("使用磁盘版本", "Use disk version")}</button></>}</div>}
            {buffer.missing === true ? <div className="oh-game-design-empty"><p>{storyText("文稿已从项目移除，你的草稿仍保留在当前会话中。", "This document was removed. Your draft is still available in this session.")}</p><textarea aria-label={storyText(`${selected} 本地草稿`, `${selected} local draft`)} value={buffer.content} readOnly /><button type="button" onClick={() => { editor.onDiscard(selected); }}>{storyText("放弃本地草稿", "Discard local draft")}</button></div>
              : source ? <textarea ref={editor.textareaRef} aria-label={selected} value={buffer.content} spellCheck={selected.endsWith(".md")} onChange={(event) => { editor.onEdit(selected, event.target.value); }} onBlur={editor.onRememberPosition} onScroll={editor.onRememberPosition} onSelect={editor.onRememberPosition} />
                : selected.toLocaleLowerCase().endsWith(".md") ? <MarkdownPreview content={buffer.content} label={selected} /> : <pre className="oh-game-source" aria-label={storyText(`${selected} 源码`, `${selected} source`)}>{buffer.content}</pre>}
            <details className="oh-game-document-source"><summary>{storyText("文稿来源", "Document source")}</summary><code>{selected}</code></details>
          </>}
    </section>
  </div>;
}
