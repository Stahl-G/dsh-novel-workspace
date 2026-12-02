import { storyText } from "./story-language.js";
import { chooseEntry, recentEntries, type EntryCatalog, type RecentMemory } from "./novel-entry-catalog.js";

/** No manuscripts, transcripts or filesystem state are stored by the launcher. */
export interface NovelEntryServices<Id extends string> {
  beginNavigation(): AbortSignal;
  pickDirectory(): Promise<string | null>;
  validateDirectory(path: string, signal: AbortSignal): Promise<string>;
  refreshCatalog(): Promise<void>;
  catalog(): EntryCatalog<Id>;
  subscribeCatalog(listener: () => void): () => void;
  memory: RecentMemory;
  /** Shared native Sessions service identity, not the component instance. */
  owner: object;
  createSession(path: string): Promise<Id>;
  openSession(id: Id): void;
}
export interface NovelEntryState<Id extends string> {
  readonly busy: boolean;
  readonly loading: boolean;
  readonly warning?: string | undefined;
  readonly error: string | undefined;
  readonly recent: readonly { path: string; id: Id }[];
}
// A cancelled UI operation can still finish creating a native Session. Keep that
// single flight until settlement so remount/reselect cannot create a duplicate.
const creates = new WeakMap<object, Map<string, Promise<string>>>();
export function createNovelEntryNavigation<Id extends string>(services: NovelEntryServices<Id>) {
  let state: NovelEntryState<Id> = { busy: false, loading: !services.catalog().ready, error: undefined, recent: [] };
  let generation = 0;
  let disposed = false;
  const listeners = new Set<() => void>();
  const update = (patch: Partial<NovelEntryState<Id>>) => {
    if (disposed) return;
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };
  const reconcile = () => {
    const catalog = services.catalog();
    if (catalog.ready) update({ loading: false, warning: services.memory.warning?.(), recent: recentEntries(catalog, services.memory.read(), (id) => services.memory.expectedPath(id)) });
  };
  const unsubscribe = services.subscribeCatalog(reconcile);
  let pending = new AbortController();
  const refresh = async (signal: AbortSignal) => {
    try {
      await Promise.all([services.refreshCatalog(), services.memory.refresh?.()]);
    } catch (cause) {
      throw new Error(storyText("无法读取会话列表，请重新打开作品目录。", "Could not read sessions. Reopen the book folder."), { cause });
    }
    if (!services.catalog().ready && !signal.aborted) {
      await new Promise<void>((resolve, reject) => {
        // The host publishes sessions and workspaces independently.
        const finish = () => { cleanup(); resolve(); };
        const check = () => { if (services.catalog().ready) finish(); };
        const stop = services.subscribeCatalog(check);
        const timer = setTimeout(() => {
          cleanup();
          reject(new Error(storyText("会话列表加载超时，请重新打开作品目录。", "Loading sessions timed out. Reopen the book folder.")));
        }, 15000);
        const cleanup = () => { clearTimeout(timer); stop(); signal.removeEventListener("abort", finish); };
        signal.addEventListener("abort", finish, { once: true });
        check();
      });
    }
    if (!signal.aborted) reconcile();
  };
  const cancel = () => {
    generation += 1;
    pending.abort();
    pending = new AbortController();
    update({ busy: false, error: undefined });
  };
  const open = async (providedPath?: string, expectedId?: Id): Promise<void> => {
    if (state.busy || disposed) return;
    pending.abort();
    pending = new AbortController();
    const own = ++generation;
    const navigation = services.beginNavigation();
    const current = () => !disposed && generation === own && !navigation.aborted;
    update({ busy: true, loading: !services.catalog().ready, error: undefined });
    try {
      const input = providedPath === undefined ? await services.pickDirectory() : providedPath.trim();
      if (!current() || input === null) return;
      if (!input) throw new Error(storyText("请填写作品目录。", "Enter a book folder."));
      const path = await services.validateDirectory(input, navigation);
      if (!current()) return;
      await refresh(AbortSignal.any([pending.signal, navigation]));
      if (!current()) return;
      if (expectedId !== undefined && !recentEntries(services.catalog(), services.memory.read(), (id) => services.memory.expectedPath(id)).some((entry) => entry.id === expectedId && entry.path === path)) throw new Error(storyText("该最近作品已失效，请重新选择目录。未新建会话。", "This recent book is unavailable. Choose its folder again. No session was created."));
      let id = expectedId ?? chooseEntry(services.catalog(), path, services.memory.read());
      if (id === undefined) {
        // Never silently replace an existing but unsupported/migrating session.
        if (services.catalog().sessions.some((row) => row.cwd === path && !row.parentId && row.origin !== "subagent")) {
          throw new Error(storyText("该作品的会话暂时不能恢复，请先在 DSH 会话列表处理。未新建会话。", "This book\u2019s session cannot be restored. Check the DSH session list. No session was created."));
        }
        let pending = creates.get(services.owner);
        if (!pending) { pending = new Map(); creates.set(services.owner, pending); }
        let attempt = pending.get(path);
        if (!attempt) {
          attempt = services.createSession(path);
          pending.set(path, attempt);
          const forget = () => { if (pending.get(path) === attempt) pending.delete(path); };
          void attempt.then(forget, forget);
        }
        id = await attempt as Id;
      }
      if (!current()) return;
      const row = services.catalog().sessions.find((entry) => entry.id === id);
      if (!row || row.cwd !== path || row.parentId || row.origin === "subagent" || row.archived) throw new Error(storyText("会话目录已变化，请重新选择作品。未打开其他会话。", "The session folder changed. Choose the book again. No other session was opened."));
      await services.memory.write([id, ...services.memory.read().filter((value) => value !== id)], { id, path });
      if (!current()) return;
      services.openSession(id);
      reconcile();
    } catch (error) {
      if (current()) update({ loading: false, error: error instanceof Error ? error.message : String(error) });
    } finally {
      if (generation === own) update({ busy: false });
    }
  };
  reconcile();
  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    open, cancel,
    restore: async () => { const own = generation; try { await refresh(pending.signal); } catch (error) { if (generation === own && !state.busy) update({ loading: false, error: error instanceof Error ? error.message : String(error) }); } },
    dispose: () => { cancel(); disposed = true; unsubscribe(); listeners.clear(); }
  };
}

/** Register the directory through the Host before creating its attached Session. */
export async function createWorkspaceSession<WorkspaceId, SessionId>(
  path: string,
  workspaces: { create(input: { path: string }): Promise<{ workspaceId: WorkspaceId }> },
  sessions: { create(input: { workspaceId: WorkspaceId }): Promise<SessionId> }
): Promise<SessionId> {
  const workspace = await workspaces.create({ path });
  return sessions.create({ workspaceId: workspace.workspaceId });
}
