import { useEffect, useMemo, useRef, useState } from "react";
import { endpoint } from "./workbench-ui.js";

export function manuscriptPath(path: string): boolean {
  return path === "正文.md" || (path.startsWith("正文/") && /\.(?:md|txt)$/iu.test(path));
}

/** Count each Han character and each remaining word, including contractions. */
export function manuscriptWords(text: string): number {
  let han = 0;
  const words = text.replace(/\p{Script=Han}/gu, () => { han++; return " "; });
  return han + (words.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’][\p{L}\p{M}\p{N}]+)*/gu)?.length ?? 0);
}

type File = { path: string; version: string };
type Count = { version: string; words: number };
type Buffer = { content: string; source: string; version: string; saved: string };

export function ManuscriptCounts({ sessionId, files, buffers, selected, limit, setLimit }: {
  sessionId: string; files: readonly File[]; buffers: Readonly<Record<string, Buffer>>;
  selected: string | undefined; limit: string; setLimit: (value: string) => void;
}) {
  const scenes = useMemo(() => files.filter(file => manuscriptPath(file.path)), [files]);
  const cache = useRef(new Map<string, Count>());
  const [counts, setCounts] = useState<ReadonlyMap<string, Count>>(new Map());
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const missing = scenes.filter(file => cache.current.get(file.path)?.version !== file.version);
    setFailed(false);
    const load = async (): Promise<void> => {
      for (const file of missing) {
        const response = await fetch(endpoint("file", sessionId, file.path), { signal: controller.signal });
        if (!response.ok) throw Error(String(response.status));
        const result = await response.json() as { version: string; content: string };
        if (controller.signal.aborted) return;
        cache.current.set(file.path, { version: result.version, words: manuscriptWords(result.content) });
      }
      if (!controller.signal.aborted) setCounts(new Map(cache.current));
    };
    void load().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [scenes, sessionId]);
  if (scenes.length === 0) return null;
  const english = document.documentElement.lang.toLowerCase().startsWith("en");
  let total = 0;
  let complete = files.length < 1000;
  let scene: number | undefined;
  for (const file of scenes) {
    const buffer = buffers[file.path];
    const cached = counts.get(file.path);
    const words = buffer && (buffer.version === file.version || buffer.source === "agent" || buffer.content !== buffer.saved)
      ? manuscriptWords(buffer.content) : cached?.version === file.version ? cached.words : undefined;
    if (words === undefined) complete = false;
    else total += words;
    if (file.path === selected) scene = words;
  }
  const difference = Number(limit) - total;
  return <div className="oh-story-counts">
    {scene !== undefined && <span data-scene-count={scene}>{english ? "Scene" : "本场"} {scene}</span>}
    <span data-manuscript-total={complete ? total : undefined}>{english ? "Manuscript" : "全篇"} {complete ? total : failed || files.length >= 1000 ? "—" : "…"}</span>
    <label>{english ? "Limit" : "上限"} <input type="number" min="1" step="1" value={limit} onChange={event => setLimit(event.currentTarget.value)} /></label>
    {complete && Number.isSafeInteger(Number(limit)) && Number(limit) > 0 && <span>{difference < 0 ? (english ? "Over" : "超出") : (english ? "Remaining" : "剩余")} {Math.abs(difference)}</span>}
  </div>;
}
