import { storyText, useEnglish } from "./story-language.js";
import { useMemo, type PointerEvent as ReactPointerEvent } from "react";
import { CreativeCanvas } from "./creative-canvas.js";
import { gameCanvasEdges, gameCanvasNodes, type GameCanvasNode } from "./game-canvas-model.js";
import type { GameCanvasState, GameProject, GameWorkspaceFile } from "./game-workspace-types.js";

export interface GameCanvasProps {
  readonly project: GameProject;
  readonly files: readonly GameWorkspaceFile[];
  readonly documents: Readonly<Record<string, string>>;
  readonly state: GameCanvasState;
  readonly onChange: (state: GameCanvasState) => void;
  readonly onOpenDocument: (path: string) => void;
  readonly onContinueInChat: (title: string, path?: string) => void;
  readonly onPlay: () => void;
}

export function GameCanvas(props: GameCanvasProps) {
  const english = useEnglish();
  const nodes = useMemo(() => gameCanvasNodes(props.project, props.files, props.documents), [props.project, props.files, props.documents, english]);
  const edges = useMemo(() => gameCanvasEdges(nodes), [nodes]);
  const open = (node: GameCanvasNode) => {
    if (node.path !== undefined) props.onOpenDocument(node.path);
    else if (node.kind === "preview") props.onPlay();
  };
  return <CreativeCanvas
    nodes={nodes}
    edges={edges}
    state={props.state}
    onChange={props.onChange}
    ariaLabel={storyText("游戏创作无限画布", "Game creation canvas")}
    helpText={storyText("拖动空白处平移 · 滚轮缩放 · 双击打开文稿", "Drag the background to pan · Scroll to zoom · Double-click to open a document")}
    empty={{
      title: storyText("创作内容会出现在这里", "Your game materials will appear here"),
      description: storyText("和 Chat 一起完成游戏设定后，文稿会自然铺到画布上。", "Discuss the game with Chat to start adding documents to the canvas."),
      actionLabel: storyText("开始构思", "Start brainstorming"),
      onAction: () => { props.onContinueInChat(storyText("开始构思游戏", "Brainstorm a game")); }
    }}
    onOpen={open}
    onContinueInChat={(node) => { props.onContinueInChat(node.title, node.path); }}
    renderNodeActions={(node) => <>
      {node.path !== undefined && <button type="button" data-document-path={node.path} aria-label={storyText(`打开文稿：${node.title}`, `Open document: ${node.title}`)} onPointerDown={stopPointer} onClick={(event) => { event.stopPropagation(); if (node.path !== undefined) props.onOpenDocument(node.path); }}>{storyText("打开文稿", "Open document")}</button>}
      {node.kind === "preview" && <button type="button" onPointerDown={stopPointer} onClick={(event) => { event.stopPropagation(); props.onPlay(); }}>{storyText("进入试玩", "Play game")}</button>}
      <button type="button" onPointerDown={stopPointer} onClick={(event) => { event.stopPropagation(); props.onContinueInChat(node.title, node.path); }}>{storyText("在 Chat 中继续", "Continue in Chat")}</button>
    </>}
    renderContextActions={(node) => node.kind === "preview"
      ? <button type="button" onClick={props.onPlay}>{storyText("进入试玩", "Play game")}</button>
      : node.path !== undefined && <button type="button" data-document-path={node.path} aria-label={storyText(`打开文稿：${node.title}`, `Open document: ${node.title}`)} onClick={() => { if (node.path !== undefined) props.onOpenDocument(node.path); }}>{storyText("打开文稿", "Open document")}</button>}
  />;
}

function stopPointer(event: ReactPointerEvent<HTMLElement>) {
  event.stopPropagation();
}
