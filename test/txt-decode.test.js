import test from "node:test";
import assert from "node:assert/strict";
import { decodeTxt } from "../src/txt-decode.js";

test("TXT decoding prefers UTF-8 and falls back to the GB18030 family", () => {
  assert.equal(decodeTxt(new TextEncoder().encode("书菌 · Moushroom")), "书菌 · Moushroom");
  assert.equal(decodeTxt(Uint8Array.from([0xca, 0xe9, 0xbe, 0xfa])), "书菌");
});
