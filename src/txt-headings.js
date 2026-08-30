// ponytail: conventional Chinese TXT headings only; add user-editable rules when real books require other conventions.
const NUMBERED_HEADING = /^第[〇零一二三四五六七八九十百千万两\d]+([部卷篇章节回])(?:$|[ \t　:：·.．、-]+.+$)/;
const NAMED_HEADING = /^(?:楔子|序章|序言|前言|引子|终章|尾声|后记|番外)(?:$|[ \t　:：·.．、-]+.+$)/;

export function classifyTxtHeading(text) {
  const title = text.trim();
  if (!title || title.length > 80 || /[\r\n]/.test(title)) return null;
  const numbered = title.match(NUMBERED_HEADING);
  if (numbered) return "部卷篇".includes(numbered[1]) ? "volume" : "chapter";
  return NAMED_HEADING.test(title) ? "chapter" : null;
}

export function splitTxtBlock(text) {
  const newline = text.indexOf("\n");
  const title = newline < 0 ? text : text.slice(0, newline);
  const kind = classifyTxtHeading(title);
  return kind
    ? { kind, title: title.trim(), body: newline < 0 ? "" : text.slice(newline + 1) }
    : { kind: null, title: "", body: text };
}

export function parseTxtSections(source) {
  const text = source.replace(/\r\n?/g, "\n");
  const sections = [];
  let cursor = 0;

  for (const raw of text.split(/\n{2,}/)) {
    const startOffset = text.indexOf(raw, cursor);
    cursor = startOffset + raw.length;
    if (!raw.trim()) continue;
    const block = splitTxtBlock(raw);

    if (block.kind) {
      const newline = raw.indexOf("\n");
      const firstLine = newline < 0 ? raw : raw.slice(0, newline);
      const titleOffset = startOffset + firstLine.indexOf(block.title);
      sections.push({
        kind: block.kind,
        title: block.title,
        startOffset: titleOffset,
        endOffset: cursor,
        blocks: block.body ? [{ text: block.body, startOffset: startOffset + newline + 1 }] : [],
      });
      continue;
    }

    if (!sections.length) sections.push({ kind: null, title: "Beginning", startOffset, endOffset: cursor, blocks: [] });
    const section = sections.at(-1);
    section.blocks.push({ text: raw, startOffset });
    section.endOffset = cursor;
  }

  if (!sections.length) sections.push({ kind: null, title: "Beginning", startOffset: 0, endOffset: 0, blocks: [] });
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
