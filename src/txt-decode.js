function detectBomlessUtf16(bytes) {
  const sampleLength = Math.min(bytes.length, 4096) & ~1;
  if (sampleLength < 4) return null;

  let evenNulls = 0;
  let oddNulls = 0;
  for (let i = 0; i < sampleLength; i += 2) {
    if (bytes[i] === 0) evenNulls += 1;
    if (bytes[i + 1] === 0) oddNulls += 1;
  }

  if ((oddNulls >= 2 && evenNulls === 0) || (oddNulls >= 8 && oddNulls > evenNulls * 4)) {
    return "utf-16le";
  }
  if ((evenNulls >= 2 && oddNulls === 0) || (evenNulls >= 8 && evenNulls > oddNulls * 4)) {
    return "utf-16be";
  }
  return null;
}

export function decodeTxt(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return new TextDecoder("utf-8").decode(bytes);
    }
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes);
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes);
  }

  const bomlessUtf16 = detectBomlessUtf16(bytes);
  if (bomlessUtf16) {
    return new TextDecoder(bomlessUtf16).decode(bytes);
  }

  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("gb18030").decode(bytes);
  }
}
