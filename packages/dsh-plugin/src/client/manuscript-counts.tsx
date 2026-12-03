import { useEffect, useMemo, useRef, useState } from "react";
import { workbenchPreferenceStorage } from "./workbench-presence.js";
import { endpoint } from "./workbench-ui.js";

export function manuscriptPath(path: string): boolean {
  return path === "正文.md" || (path.startsWith("正文/") && /\.(?:md|txt)$/iu.test(path));
}

/** Prose counts include Chinese punctuation and heading text. Markdown heading markers are syntax. */
export function manuscriptWords(text: string): number {
  let individuallyCounted = 0;
  const spaced = text.replace(/(?<=\p{Script=Han})[,.!?]|[,.!?](?=\p{Script=Han})/gu, () => {
    individuallyCounted++;
    return " ";
  });
  const words = spaced.replace(/[\p{Script=Han}\u3001-\u303F\uFF01-\uFF5E“”‘’…—·]+/gu, run => {
    if (!/[\p{Script=Han}\u3001-\u303F\uFF01-\uFF5E]/u.test(run)) return run;
    individuallyCounted += Array.from(run).length;
    return " ";
  });
  const joinedNumbers = words.replace(/(?<=\d)\.(?=\d)|(?<=\d),(?=\d{3}(?:\D|$))/gu, "");
  return individuallyCounted + (joinedNumbers.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’][\p{L}\p{M}\p{N}]+)*/gu)?.length ?? 0);
}

/** Accept only positive integral quotas; decimal 万 is shifted exactly in base ten. */
export function parseManuscriptLimit(raw: string): string | undefined {
  const value = raw.normalize("NFKC").trim();
  if (!value) return "";
  const match = /^(\d+)(?:\.(\d+))?\s*(万)?\s*字?$/u.exec(value);
  if (!match) return undefined;
  const fraction = (match[2] ?? "").replace(/0+$/u, "");
  const places = match[3] ? 4 : 0;
  if (fraction.length > places) return undefined;
  const number = Number((match[1] ?? "") + fraction.padEnd(places, "0"));
  return number > 0 && Number.isSafeInteger(number) ? String(number) : undefined;
}

function readLimit(key: string): string {
  try { return parseManuscriptLimit(workbenchPreferenceStorage()?.getItem(key) ?? "") ?? ""; }
  catch { return ""; }
}

type File = { path: string; version: string };
type Count = { version: string; words: number };
type Buffer = { content: string; source: string; version: string; saved: string };

export function ManuscriptCounts({ english, sessionId, cwd, files, buffers, selected }: {
  english: boolean; sessionId: string; cwd: string; files: readonly File[]; buffers: Readonly<Record<string, Buffer>>;
  selected: string | undefined;
}) {
  const key = "oh-story.manuscript-limit." + cwd;
  const [limit, setLimit] = useState(() => readLimit(key));
  const [draft, setDraft] = useState<string>();
  const editLimit = (raw: string): void => {
    setDraft(raw);
    const parsed = parseManuscriptLimit(raw);
    if (parsed === undefined) return;
    setLimit(parsed);
    try { workbenchPreferenceStorage()?.setItem(key, parsed); }
    catch { /* Continue with the in-memory limit when browser storage is unavailable. */ }
  };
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
    <label>{english ? "Limit" : "上限"} <input type="text" value={draft ?? limit}
      onChange={event => editLimit(event.currentTarget.value)} onBlur={() => setDraft(undefined)}
      onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur(); }} /></label>
    {complete && limit !== "" && <span data-manuscript-remaining={difference}>
      {difference < 0 ? (english ? "Over" : "超出") : (english ? "Remaining" : "剩余")} {Math.abs(difference)}
    </span>}
  </div>;
}
