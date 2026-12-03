import { describe, expect, it } from "vitest";
import { manuscriptPath, manuscriptWords, parseManuscriptLimit } from "../src/client/manuscript-counts.js";

describe("manuscript counts", () => {
  it("includes prose but excludes planning and notes", () => {
    expect(["正文.md", "正文/Scene 01.md", "正文/旧稿/序.txt"].every(manuscriptPath)).toBe(true);
    expect(["小节大纲.md", "设定/笔记.md", "正文/目录.json"].some(manuscriptPath)).toBe(false);
  });
  it("counts mixed scripts with Chinese punctuation and heading text", () => {
    expect(manuscriptWords("# 雾到Pier九\n\nDon't stop，船来了。")).toBe(11);
    expect(manuscriptWords("你好,世界!")).toBe(6);
    expect(manuscriptWords("“Two words”")).toBe(2);
    expect(manuscriptWords("圆周率约3.14，增长了12.5%")).toBe(10);
    expect(manuscriptWords("1,200 words")).toBe(2);
    expect(manuscriptWords("Hello world, this is a test.")).toBe(6);
    expect(manuscriptWords("# 第一场 潮声\n\n甲，乙。")).toBe(9);
    expect(manuscriptWords("——\n\n")).toBe(0);
  });
  it("counts both inclusive ranges independently and treats ideographic space as whitespace", () => {
    for (const [first, last] of [[0x3001, 0x303f], [0xff01, 0xff5e]] as const) {
      const range = Array.from({ length: last - first + 1 }, (_, i) => String.fromCodePoint(first + i)).join("");
      expect(manuscriptWords(range)).toBe(last - first + 1);
    }
    expect(manuscriptWords("海　——　岸")).toBe(2);
  });

  it("counts connected Chinese punctuation through quotes and repeated marks", () => {
    for (const text of ["她说：“潮回了。”", "“‘𠀀。’”", "潮——", "……潮", "，……——·", "甲·乙"]) {
      expect(manuscriptWords(text)).toBe(Array.from(text).length);
    }
    expect(manuscriptWords("‘Don’t stop’ — wait …")).toBe(3);
  });
});

describe("manuscript limits", () => {
  it("normalizes common contest limits and clears an empty limit", () => {
    for (const input of ["15000", "1.5 万字", "１．５万字", "1.50000万", "15000 字"]) expect(parseManuscriptLimit(input)).toBe("15000");
    expect(parseManuscriptLimit("0.0001万")).toBe("1");
    expect(parseManuscriptLimit(" ")).toBe("");
  });
  it("rejects fractions of a word, malformed units and unsafe integers", () => {
    for (const input of ["0", "-2", "0.5", "0.00001万", "1e4", "2k", "9007199254740992"]) expect(parseManuscriptLimit(input)).toBeUndefined();
  });
});
