function normalizedIndex(source) {
  let text = "";
  const starts = [];
  const ends = [];

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (/\s/u.test(character)) {
      if (!text || text.endsWith(" ")) {
        if (text) ends[ends.length - 1] = index + 1;
        continue;
      }
      text += " ";
      starts.push(index);
      ends.push(index + 1);
    } else {
      text += character;
      starts.push(index);
      ends.push(index + 1);
    }
  }

  if (text.endsWith(" ")) {
    text = text.slice(0, -1);
    starts.pop();
    ends.pop();
  }
  return { text, starts, ends };
}

export function normalizeAnnotationText(text) {
  return normalizedIndex(String(text || "")).text;
}

function commonPrefix(left, right) {
  let length = 0;
  while (length < left.length && length < right.length && left[length] === right[length]) length += 1;
  return length;
}

function commonSuffix(left, right) {
  let length = 0;
  while (length < left.length && length < right.length && left[left.length - 1 - length] === right[right.length - 1 - length]) length += 1;
  return length;
}

export function findAnnotationMatches(source, selector, limit = 20) {
  const indexed = normalizedIndex(String(source || ""));
  const quote = normalizeAnnotationText(selector?.quote);
  if (!quote) return [];
  const prefix = normalizeAnnotationText(selector?.prefix);
  const suffix = normalizeAnnotationText(selector?.suffix);
  const matches = [];

  for (let position = indexed.text.indexOf(quote); position >= 0; position = indexed.text.indexOf(quote, position + 1)) {
    const start = indexed.starts[position];
    const end = indexed.ends[position + quote.length - 1];
    const before = normalizeAnnotationText(source.slice(Math.max(0, start - Math.max(320, prefix.length * 3)), start));
    const after = normalizeAnnotationText(source.slice(end, end + Math.max(320, suffix.length * 3)));
    matches.push({
      start,
      end,
      contextScore: commonSuffix(before, prefix) + commonPrefix(after, suffix),
      distance: Math.abs(start - (Number(selector?.offset) || 0)),
    });
  }

  return matches
    .sort((left, right) => right.contextScore - left.contextScore || left.distance - right.distance || left.start - right.start)
    .slice(0, limit);
}
