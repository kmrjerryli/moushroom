// Conventional Chinese and numbered English TXT headings; single-newline chapters and indented paragraphs are supported.
const NUMBERED_HEADING = /^第[〇零一二三四五六七八九十百千万两\d]+([部卷篇章节回集幕])(?:$|[ \t　:：·.．、—\-]+.+$)/;
const NAMED_HEADING = /^(?:楔子|序章|序言|前言|引子|引章|终章|尾声|后记|番外(?:\s*[\d〇零一二三四五六七八九十百]+)?)(?:$|[ \t　:：·.．、—\-]+.+$)/;
const EN_VOLUME_HEADING = /^(?:Part|Book|Volume)\s+(?:[IVXLCDM]+|\d+|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Eleven|Twelve)(?:$|[ \t:·.\-—]+.+$)/i;
const EN_CHAPTER_HEADING = /^Chapter\s+(?:[IVXLCDM]+|\d+|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Eleven|Twelve|Thirteen|Fourteen|Fifteen|Sixteen|Seventeen|Eighteen|Nineteen|Twenty)(?:$|[ \t:·.\-—]+.+$)/i;

export function classifyTxtHeading(text) {
  const title = text.trim();
  if (!title || title.length > 80 || /[\r\n]/.test(title)) return null;
  const numbered = title.match(NUMBERED_HEADING);
  if (numbered) return "部卷篇集".includes(numbered[1]) ? "volume" : "chapter";
  if (NAMED_HEADING.test(title)) return "chapter";
  if (EN_VOLUME_HEADING.test(title)) return "volume";
  if (EN_CHAPTER_HEADING.test(title)) return "chapter";
  return null;
}

export function splitTxtBlock(text) {
  const newline = text.indexOf("\n");
  const title = newline < 0 ? text : text.slice(0, newline);
  const kind = classifyTxtHeading(title);
  return kind
    ? { kind, title: title.trim(), body: newline < 0 ? "" : text.slice(newline + 1) }
    : { kind: null, title: "", body: text };
}

export const MAX_SECTION_CHARS = 30_000;
export const MAX_SECTION_BLOCKS = 300;

export function parseTxtSections(source) {
  const text = source.replace(/\r\n?/g, "\n");
  const sections = [];
  let pending = null;

  const flushPending = () => {
    if (!pending) return;
    if (!sections.length) {
      sections.push({
        kind: null,
        title: "Beginning",
        startOffset: pending.startOffset,
        endOffset: pending.endOffset,
        blocks: [],
      });
    }
    let section = sections.at(-1);
    if (
      section.blocks.length >= MAX_SECTION_BLOCKS
      || (section.blocks.length > 0 && pending.endOffset - section.startOffset >= MAX_SECTION_CHARS)
    ) {
      section = {
        kind: null,
        title: "",
        startOffset: pending.startOffset,
        endOffset: pending.endOffset,
        blocks: [],
      };
      sections.push(section);
    }
    section.blocks.push({
      text: text.slice(pending.startOffset, pending.endOffset),
      startOffset: pending.startOffset,
    });
    section.endOffset = pending.endOffset;
    pending = null;
  };

  let lineStart = 0;
  while (lineStart < text.length) {
    const nextNewline = text.indexOf("\n", lineStart);
    const lineEnd = nextNewline < 0 ? text.length : nextNewline;
    const line = text.slice(lineStart, lineEnd);

    if (!line.trim()) {
      flushPending();
    } else {
      const kind = classifyTxtHeading(line);
      if (kind) {
        flushPending();
        const trimmed = line.trim();
        const titleOffset = lineStart + line.indexOf(trimmed);
        sections.push({
          kind,
          title: trimmed,
          startOffset: titleOffset,
          endOffset: lineEnd,
          blocks: [],
        });
      } else {
        if (!sections.length) {
          sections.push({
            kind: null,
            title: "Beginning",
            startOffset: lineStart,
            endOffset: lineEnd,
            blocks: [],
          });
        }
        const startsIndentedParagraph = /^(?:[\u3000\t]| {2,})/.test(line);
        if (pending && (startsIndentedParagraph || lineEnd - pending.startOffset > 1200)) {
          flushPending();
        }
        if (!pending) {
          pending = { startOffset: lineStart, endOffset: lineEnd };
        } else {
          pending.endOffset = lineEnd;
        }
        sections.at(-1).endOffset = lineEnd;
      }
    }

    if (nextNewline < 0) break;
    lineStart = nextNewline + 1;
  }

  flushPending();
  if (!sections.length) {
    sections.push({ kind: null, title: "Beginning", startOffset: 0, endOffset: 0, blocks: [] });
  }
  return { text, sections };
}

export function findTxtHeadingContext(sections, offset) {
  let volume = null;
  let chapter = null;
  let sectionIndex = 0;

  for (let index = 0; index < sections.length && sections[index].startOffset <= offset; index += 1) {
    sectionIndex = index;
    if (sections[index].kind === "volume") {
      volume = sections[index];
      chapter = null;
    } else if (sections[index].kind === "chapter") {
      chapter = sections[index];
    }
  }

  return { volume, chapter, sectionIndex };
}
