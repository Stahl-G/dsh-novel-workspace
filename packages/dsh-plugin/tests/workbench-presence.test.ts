import { describe, expect, it } from "vitest";
import {
  hasCreativeProject,
  isManuscriptWrite,
  readWorkbenchPreference,
  resolveWorkbenchOpen,
  workbenchPreferenceKey,
  writeWorkbenchPreference,
  type WorkbenchPreferenceStorage
} from "../src/client/workbench-presence.js";

function storage(entries: Record<string, string> = {}): WorkbenchPreferenceStorage & { readonly entries: Record<string, string> } {
  return {
    entries,
    getItem: (key) => entries[key] ?? null,
    setItem: (key, value) => { entries[key] = value; }
  };
}

function workspace(overrides: Partial<Parameters<typeof hasCreativeProject>[0]> = {}) {
  return { files: [], games: [], videos: [], ...overrides } as NonNullable<Parameters<typeof hasCreativeProject>[0]>;
}

describe("creative project presence", () => {
  it("treats an unloaded workspace as having nothing to show", () => {
    expect(hasCreativeProject(undefined)).toBe(false);
  });

  it("opens for a first manuscript write while the workspace listing is still empty", () => {
    for (const path of ["正文.md", "正文/第001章.md"]) {
      expect(isManuscriptWrite({ activity: { name: "write" }, path })).toBe(true);
      expect(isManuscriptWrite({ activity: { name: "edit" }, path })).toBe(false);
    }
    for (const path of ["README.md", "设定.md", "正文/notes.json", "剧集/EP001/剧本.md"]) {
      expect(isManuscriptWrite({ activity: { name: "write" }, path })).toBe(false);
    }
  });

  it("recognizes creative files, workspace games and video projects", () => {
    expect(hasCreativeProject(workspace({ files: [{ path: "正文/第001章.md" }] }))).toBe(true);
    expect(hasCreativeProject(workspace({ games: [{ id: "letter" }] }))).toBe(true);
    expect(hasCreativeProject(workspace({ videos: [{ id: "recap" }] }))).toBe(true);
  });
});

describe("workbench open state", () => {
  it("follows the workspace when the creator has not chosen", () => {
    expect(resolveWorkbenchOpen(undefined, true)).toBe(true);
    expect(resolveWorkbenchOpen(undefined, false)).toBe(false);
  });

  it("keeps an explicit choice against what the workspace contains", () => {
    expect(resolveWorkbenchOpen("closed", true)).toBe(false);
    expect(resolveWorkbenchOpen("open", false)).toBe(true);
  });
});

describe("workbench preference storage", () => {
  it("keeps one choice per workspace", () => {
    const store = storage();
    writeWorkbenchPreference(store, "/work/novel", "closed");
    writeWorkbenchPreference(store, "/work/drama", "open");

    expect(store.entries[workbenchPreferenceKey("/work/novel")]).toBe("closed");
    expect(readWorkbenchPreference(store, "/work/novel")).toBe("closed");
    expect(readWorkbenchPreference(store, "/work/drama")).toBe("open");
    expect(readWorkbenchPreference(store, "/work/unknown")).toBeUndefined();
  });

  it("ignores an unusable storage, an unknown workspace and foreign values", () => {
    const refusing: WorkbenchPreferenceStorage = {
      getItem: () => { throw new Error("site data is blocked"); },
      setItem: () => { throw new Error("site data is blocked"); }
    };
    expect(readWorkbenchPreference(refusing, "/work/novel")).toBeUndefined();
    expect(() => { writeWorkbenchPreference(refusing, "/work/novel", "closed"); }).not.toThrow();
    expect(readWorkbenchPreference(undefined, "/work/novel")).toBeUndefined();
    expect(readWorkbenchPreference(storage(), undefined)).toBeUndefined();
    expect(readWorkbenchPreference(storage({ [workbenchPreferenceKey("/work/novel")]: "maybe" }), "/work/novel")).toBeUndefined();
  });
});
