import test from "node:test";
import assert from "node:assert/strict";
import { findAnnotationMatches, normalizeAnnotationText } from "../src/annotation-matches.js";

test("annotation matching ignores whitespace changes and ranks surrounding context", () => {
  const source = "First chapter. The same phrase is here.\n\nSecond chapter. The   same\nphrase is there.";
  const matches = findAnnotationMatches(source, {
    quote: "The same phrase",
    prefix: "Second chapter.",
    suffix: "is there.",
    offset: 0,
  });

  assert.equal(normalizeAnnotationText("  one\n two  "), "one two");
  assert.equal(source.slice(matches[0].start, matches[0].end), "The   same\nphrase");
  assert.equal(matches.length, 2);
});
