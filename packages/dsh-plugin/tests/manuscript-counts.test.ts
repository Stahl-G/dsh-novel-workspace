import { describe, expect, it } from "vitest";
import { manuscriptPath, manuscriptWords } from "../src/client/manuscript-counts.js";

describe("manuscript counts", () => {
  it("includes prose but excludes planning and notes", () => {
    expect(["正文.md", "正文/Scene 01.md", "正文/旧稿/序.txt"].every(manuscriptPath)).toBe(true);
    expect(["小节大纲.md", "设定/笔记.md", "正文/目录.json"].some(manuscriptPath)).toBe(false);
  });
  it("counts mixed scripts without punctuation or Markdown markers", () => {
    expect(manuscriptWords("# 雾到Pier九\n\nDon't stop，船来了。")).toBe(9);
    expect(manuscriptWords("——\n\n")).toBe(0);
  });
});
