function newer(a, b) {
  if (!a) return b;
  if (!b) return a;
  return String(a.updatedAt || "") >= String(b.updatedAt || "") ? a : b;
}

function mergeEntries(local = {}, remote = {}) {
  const merged = {};
  for (const key of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    merged[key] = structuredClone(newer(local[key], remote[key]));
  }
  return merged;
}

export function mergeStates(local = {}, remote = {}) {
  return {
    version: 1,
    settings: structuredClone(newer(local.settings, remote.settings) || null),
    positions: mergeEntries(local.positions, remote.positions),
    presets: mergeEntries(local.presets, remote.presets),
    deletedBooks: mergeEntries(local.deletedBooks, remote.deletedBooks),
  };
}

export function mergeAnnotationStates(local = {}, remote = {}) {
  return {
    version: 1,
    annotations: mergeEntries(local.annotations, remote.annotations),
  };
}
