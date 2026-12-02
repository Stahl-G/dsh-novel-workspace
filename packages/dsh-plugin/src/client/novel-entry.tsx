import { storyText, useEnglish } from "./story-language.js";
import type { Context } from "@deepseek-ai/cordis";
import type { ISessions } from "@deepseek-ai/dsh-api-session-controller/client";
import type { MainPanelId } from "@deepseek-ai/dsh-client-ui-layout/client";
import type {} from "@deepseek-ai/dsh-client-ui-workspace/client";
import type {} from "@deepseek-ai/dsh-client-ui-sidebar/client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createNovelEntryNavigation, createWorkspaceSession } from "./novel-entry-navigation.js";
import { absoluteBookPath, hostRecentMemory } from "./novel-entry-memory.js";
import { novelRecentRemote } from "./novel-entry-contract.js";
import type { NovelRecentRemote } from "../novel-recent-contract.js";

export const NOVEL_ENTRY_PANEL = "kaitu-novel" as MainPanelId;
type WorkspaceId = NonNullable<NonNullable<Parameters<ISessions["create"]>[0]>["workspaceId"]>;
type SessionId = Awaited<ReturnType<ISessions["create"]>>;
type Navigation = ReturnType<typeof createNovelEntryNavigation<SessionId>>;

/** Only a directory/session launcher. The upstream overlay remains the sole workbench. */
export function NovelEntry({ navigation }: { navigation: Navigation }) {
  const state = useSyncExternalStore(navigation.subscribe, navigation.getSnapshot, navigation.getSnapshot);
  useEnglish();
  const [path, setPath] = useState("");
  useEffect(() => () => navigation.cancel(), [navigation]);
  return <section data-kaitu-novel-entry aria-label={storyText("写作", "Writing")} style={{ padding: "32px", maxWidth: "840px", margin: "0 auto" }}>
    <h1>{storyText("写作", "Writing")}</h1>
    {state.recent.length > 0 && <nav aria-label={storyText("最近打开的作品", "Recent books")} style={{ display: "grid", gap: "8px", marginTop: "24px" }}>
      {state.recent.map((entry) => <button key={entry.path} title={entry.path} type="button" disabled={state.busy} onClick={() => { void navigation.open(entry.path, entry.id); }}>{entry.path.split(/[\\/]/u).filter(Boolean).at(-1) ?? entry.path}</button>)}
    </nav>}
    {state.loading && <p role="status">{storyText("正在加载会话列表…", "Loading sessions\u2026")}</p>}
    <button type="button" disabled={state.busy} onClick={() => { void navigation.open(); }}>{storyText("打开作品目录", "Open book folder")}</button>
    <form style={{ display: "flex", gap: "8px", marginTop: "16px" }} onSubmit={(event) => { event.preventDefault(); void navigation.open(path); }}>
      <input aria-label={storyText("作品目录路径", "Book folder path")} placeholder={storyText("或粘贴作品目录路径", "Or paste a book folder path")} value={path} onChange={(event) => setPath(event.target.value)} style={{ flex: 1, minWidth: 0 }} />
      <button type="submit" disabled={state.busy || !path.trim()}>{storyText("打开", "Open")}</button>
      {state.busy && <button type="button" onClick={navigation.cancel}>{storyText("取消", "Cancel")}</button>}
    </form>
    {state.warning && <p role="status">{state.warning}</p>}
    {state.error && <p role="alert">{state.error}</p>}

  </section>;
}

function ContinueBook({ navigation, openPanel }: { navigation: Navigation; openPanel: () => void }) {
  const state = useSyncExternalStore(navigation.subscribe, navigation.getSnapshot, navigation.getSnapshot);
  const book = state.recent[0];
  const english = useEnglish();
  const title = book?.path.split(/[\\/]/u).filter(Boolean).at(-1);
  const label = title ? (english ? `Continue ${title}` : `继续写《${title}》`) : (english ? "Open a book" : "打开作品");
  return <button type="button" disabled={state.busy} onClick={() => {
    openPanel();
    if (book) void navigation.open(book.path, book.id);
  }}>{label}</button>;
}

export function registerNovelEntry(context: Context): void {
  context.plugin({
    inject: ["layout", "sessions", "workspaces", "uiWorkspace", "slots", "remote", "typert"],
    apply(ctx: Context) {
      // DSH declares a legacy SessionStore on Context; upstream uses the controller facade at this boundary.
      const sessions = ctx.sessions as unknown as ISessions;
      // Same public workspace catalog consumed by native uiWorkspace. The
      // plugin creates a native workspace before a new Session, never edits archived identities.
      const workspaces = ctx.get("workspaces") as {
        list: { getSnapshot(): { phase: string; archivedSessionIds: readonly string[] }; subscribe(listener: () => void): () => void };
        create(input: { path: string }): Promise<{ workspaceId: WorkspaceId; path: string }>;
      };
      // Mount and consume in different Cordis scopes: the consumer cannot wait
      // for the namespace service that its own apply would have to create.
      const mounted = new Promise<NovelRecentRemote>((resolve, reject) => {
        ctx.plugin({
          inject: ["remote", "remote.kaituNovelRecent"],
          apply(consumer: Context) { resolve(consumer.remote.kaituNovelRecent); }
        });
        void ctx.remote.$mount(novelRecentRemote).catch(reject);
      });
      const memory = hostRecentMemory({
        read: async () => { const remote = await mounted; const result = await remote.read(); if (!result.ok) throw new Error("Recent read unavailable"); return result.value; },
        touch: async (id) => { const remote = await mounted; const result = await remote.touch(id); if (!result.ok) throw new Error("Recent save unavailable"); return result.value; }
      });
      const navigation = createNovelEntryNavigation<SessionId>({
        owner: sessions,
        memory,
        refreshCatalog: () => sessions.refresh(),
        catalog: () => {
          const snapshot = sessions.list.getSnapshot();
          const workspace = workspaces.list.getSnapshot();
          return { ready: snapshot.phase === "ready" && workspace.phase === "ready", sessions: snapshot.ids.flatMap((id) => {
            const row = snapshot.byId[id];
            return row ? [{ ...row, archived: workspace.archivedSessionIds.includes(id) }] : [];
          }) };
        },
        subscribeCatalog: (listener) => {
          const stopSessions = sessions.list.subscribe(listener);
          const stopWorkspaces = workspaces.list.subscribe(listener);
          return () => { stopSessions(); stopWorkspaces(); };
        },
        validateDirectory: async (path) => {
          // Host canonicalization (not string equality) resolves /var symlinks
          // and Windows path spelling before selecting a durable Session.
          const workspace = await workspaces.create({ path: absoluteBookPath(path) });
          return workspace.path;
        },
        beginNavigation: () => ctx.layout.beginNavigation(),
        pickDirectory: () => ctx.uiWorkspace.pickDirectory(),
        createSession: (path) => createWorkspaceSession(path, workspaces, sessions),
        openSession: (id) => ctx.uiWorkspace.openSession(id)
      });
      void navigation.restore();
      ctx.effect(() => () => navigation.dispose());
      ctx.slots.inject("oh-story.continue", () => ctx.slots.register({
        name: "oh-story.continue", inject: () => ({ navigation, openPanel: () => ctx.layout.selectPanel(NOVEL_ENTRY_PANEL) })
      }, ContinueBook));
      ctx.slots.inject("main", () => ctx.slots.register({
        name: "main", key: NOVEL_ENTRY_PANEL, inject: () => ({ navigation })
      }, NovelEntry));
      ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
        name: "sidebar.panellist", id: NOVEL_ENTRY_PANEL, order: 25, label: () => storyText("写作", "Writing")
      }, () => <span aria-hidden>▤</span>));
    }
  });
}
