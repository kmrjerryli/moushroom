import test from "node:test";
import assert from "node:assert/strict";
import { classifyTxtHeading, findTxtHeadingContext, parseTxtSections, splitTxtBlock } from "../src/txt-headings.js";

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
