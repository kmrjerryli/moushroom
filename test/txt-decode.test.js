import test from "node:test";
import assert from "node:assert/strict";
import { decodeTxt } from "../src/txt-decode.js";

function encodeUtf16(text, { bigEndian = false, bom = true } = {}) {
  const length = text.length * 2 + (bom ? 2 : 0);
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  let offset = 0;
  if (bom) {
    bytes[0] = bigEndian ? 0xfe : 0xff;
    bytes[1] = bigEndian ? 0xff : 0xfe;
    offset = 2;
  }
  for (let i = 0; i < text.length; i += 1) {
    view.setUint16(offset + i * 2, text.charCodeAt(i), !bigEndian);
  }
  return bytes;
}

test("TXT decoding prefers UTF-8 and falls back to the GB18030 family", () => {
  assert.equal(decodeTxt(new TextEncoder().encode("书菌 · Moushroom")), "书菌 · Moushroom");
  assert.equal(decodeTxt(Uint8Array.from([0xca, 0xe9, 0xbe, 0xfa])), "书菌");
});

test("TXT decoding handles UTF-8 BOM and strips leading BOM", () => {
  const encoded = new TextEncoder().encode("书菌 · Moushroom");
  const withBom = new Uint8Array(encoded.length + 3);
  withBom.set([0xef, 0xbb, 0xbf], 0);
  withBom.set(encoded, 3);
  const decoded = decodeTxt(withBom);
  assert.equal(decoded, "书菌 · Moushroom");
  assert.equal(decoded.startsWith("\uFEFF"), false);
});

test("TXT decoding handles UTF-16 LE and UTF-16 BE with BOM", () => {
  const sample = "《宰执天下》\r\nAuthor: cuslaa\r\n====";

  const leDecoded = decodeTxt(encodeUtf16(sample, { bigEndian: false, bom: true }));
  assert.equal(leDecoded, sample);
  assert.equal(leDecoded.startsWith("\uFEFF"), false);

  const beDecoded = decodeTxt(encodeUtf16(sample, { bigEndian: true, bom: true }));
  assert.equal(beDecoded, sample);
  assert.equal(beDecoded.startsWith("\uFEFF"), false);
});

test("TXT decoding detects BOM-less UTF-16 LE and UTF-16 BE", () => {
  const sample = "第一章 宰执天下\r\nASCII line 123\r\n";

  assert.equal(decodeTxt(encodeUtf16(sample, { bigEndian: false, bom: false })), sample);
  assert.equal(decodeTxt(encodeUtf16(sample, { bigEndian: true, bom: false })), sample);
});
