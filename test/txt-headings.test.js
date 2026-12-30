import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_SECTION_BLOCKS,
  MAX_SECTION_CHARS,
  classifyTxtHeading,
  findTxtHeadingContext,
  parseTxtSections,
  splitTxtBlock,
} from "../src/txt-headings.js";

test("TXT headings recognize volumes and chapters without mistaking prose for contents", () => {
  assert.equal(classifyTxtHeading("第二部 未完成"), "volume");
  assert.equal(classifyTxtHeading("第八卷：致新世界"), "volume");
  assert.equal(classifyTxtHeading("第943章 尾声"), "chapter");
  assert.equal(classifyTxtHeading("序章"), "chapter");
  assert.equal(classifyTxtHeading("第二部队继续向前。"), null);
  assert.equal(classifyTxtHeading("第一章\n这不是独立标题。"), null);
  assert.deepEqual(splitTxtBlock("第一章 统一分配\n　　正文从下一行开始。"), {
    kind: "chapter",
    title: "第一章 统一分配",
    body: "　　正文从下一行开始。",
  });
});

test("TXT sections retain stable source offsets while grouping chapter paragraphs", () => {
  const source = "Preface\r\n\r\n第二部 风起\r\n卷首语\r\n\r\n第一章 回家\r\n第一段。\r\n\r\n第二段。";
  const { text, sections } = parseTxtSections(source);
  assert.equal(sections.length, 3);
  assert.deepEqual(sections.map(({ kind, title }) => ({ kind, title })), [
    { kind: null, title: "Beginning" },
    { kind: "volume", title: "第二部 风起" },
    { kind: "chapter", title: "第一章 回家" },
  ]);
  assert.equal(text.slice(sections[2].startOffset, sections[2].startOffset + sections[2].title.length), "第一章 回家");
  assert.equal(sections[2].blocks.length, 2);
  assert.equal(text.slice(sections[2].blocks[1].startOffset, sections[2].blocks[1].startOffset + 4), "第二段。");
});

test("TXT location carries the current volume into its chapters", () => {
  const { sections } = parseTxtSections("第二部 风起\n\n第一章 回家\n正文。\n\n第二章 远行\n正文。");
  const location = findTxtHeadingContext(sections, sections[2].startOffset + 2);
  assert.equal(location.volume.title, "第二部 风起");
  assert.equal(location.chapter.title, "第二章 远行");
  assert.equal(location.sectionIndex, 2);
});

test("single-newline Chinese TXT chapters and indented paragraphs split with exact offsets", () => {
  const source = [
    "第一卷 启程",
    "第一章 初遇",
    "　　第一段。",
    "　　第二段。",
    "第二章 重逢",
    "　　第三段。",
  ].join("\n");
  const { text, sections } = parseTxtSections(source);
  assert.deepEqual(sections.map(({ kind, title }) => ({ kind, title })), [
    { kind: "volume", title: "第一卷 启程" },
    { kind: "chapter", title: "第一章 初遇" },
    { kind: "chapter", title: "第二章 重逢" },
  ]);
  assert.equal(sections[1].blocks.length, 2);
  assert.equal(sections[1].blocks[0].text, "　　第一段。");
  assert.equal(sections[1].blocks[1].text, "　　第二段。");
  for (const section of sections) {
    for (const block of section.blocks) {
      assert.equal(text.slice(block.startOffset, block.startOffset + block.text.length), block.text);
    }
  }
});

test("numbered English Part/Chapter headings work while bare Preface stays Beginning", () => {
  assert.equal(classifyTxtHeading("Part I: Dawn"), "volume");
  assert.equal(classifyTxtHeading("Volume 2 - Returning"), "volume");
  assert.equal(classifyTxtHeading("Chapter 12: The Lantern"), "chapter");
  assert.equal(classifyTxtHeading("Chapter IV"), "chapter");
  assert.equal(classifyTxtHeading("Preface"), null);

  const { sections } = parseTxtSections("Preface\nIntro line.\nPart 1: Begin\nChapter 1: Hello\nWorld.");
  assert.deepEqual(sections.map(({ kind, title }) => ({ kind, title })), [
    { kind: null, title: "Beginning" },
    { kind: "volume", title: "Part 1: Begin" },
    { kind: "chapter", title: "Chapter 1: Hello" },
  ]);
});

test("oversized heading-less TXT sections split into continuation sections with exact offsets and context", () => {
  const blockCount = MAX_SECTION_BLOCKS + 10;
  const paragraphs = Array.from({ length: blockCount }, (_, i) => `Paragraph ${i}: ${"x".repeat(120)}`);
  const source = ["第一卷 测试", "第一章 长章", ...paragraphs].join("\n\n");
  const { text, sections } = parseTxtSections(source);

  assert.ok(sections.length >= 3, "expected at least one continuation section");
  assert.equal(sections[0].kind, "volume");
  assert.equal(sections[1].kind, "chapter");

  const continuation = sections[2];
  assert.equal(continuation.kind, null);
  assert.equal(continuation.title, "");
  assert.ok(sections[1].blocks.length <= MAX_SECTION_BLOCKS);
  assert.ok(sections[1].endOffset - sections[1].startOffset <= MAX_SECTION_CHARS + 150);

  for (const section of sections) {
    for (const block of section.blocks) {
      assert.equal(text.slice(block.startOffset, block.startOffset + block.text.length), block.text);
    }
  }

  const context = findTxtHeadingContext(sections, continuation.startOffset + 1);
  assert.equal(context.volume.title, "第一卷 测试");
  assert.equal(context.chapter.title, "第一章 长章");
  assert.equal(context.sectionIndex, 2);
});
