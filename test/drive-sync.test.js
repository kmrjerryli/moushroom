import test from "node:test";
import assert from "node:assert/strict";
import { createDriveSync } from "../src/drive.js";

function createMemoryStorage({ books = [], bookFiles = {}, preferences = {}, presets = [], annotations = [] } = {}) {
  const bookMap = new Map(books.map((book) => [book.id, structuredClone(book)]));
  const fileMap = new Map(Object.entries(bookFiles));
  const prefMap = new Map(Object.entries(preferences));
  const presetMap = new Map(presets.map((preset) => [preset.id, structuredClone(preset)]));
  const annotationMap = new Map(annotations.map((annotation) => [annotation.id, structuredClone(annotation)]));

  return {
    listBooks: async () => [...bookMap.values()].map((book) => structuredClone(book)),
    getBook: async (id) => structuredClone(bookMap.get(id)),
    getBookFile: async (id) => fileMap.get(id) ?? null,
    saveBook: async (book, fileBlob) => {
      const { file: inlineFile, ...meta } = book;
      const blob = fileBlob !== undefined ? fileBlob : inlineFile;
      if (blob === null) {
        fileMap.delete(meta.id);
        bookMap.set(meta.id, structuredClone({ ...meta, hasLocalFile: false }));
      } else if (blob !== undefined) {
        fileMap.set(meta.id, blob);
        bookMap.set(meta.id, structuredClone({ ...meta, hasLocalFile: true }));
      } else {
        bookMap.set(meta.id, structuredClone({ ...meta, hasLocalFile: Boolean(meta.hasLocalFile) }));
      }
    },
    saveBookFile: async (id, fileBlob) => {
      fileMap.set(id, fileBlob);
      const existing = bookMap.get(id);
      if (existing) bookMap.set(id, { ...existing, hasLocalFile: true });
    },
    deleteBook: async (id) => {
      bookMap.delete(id);
      fileMap.delete(id);
    },
    getPreference: async (key) => structuredClone(prefMap.get(key)),
    setPreference: async (key, value) => { prefMap.set(key, structuredClone(value)); },
    listPresets: async () => [...presetMap.values()].map((preset) => structuredClone(preset)),
    savePreset: async (preset) => { presetMap.set(preset.id, structuredClone(preset)); },
    listAnnotations: async (bookId) => [...annotationMap.values()]
      .filter((annotation) => !bookId || annotation.bookId === bookId)
      .map((annotation) => structuredClone(annotation)),
    saveAnnotation: async (annotation) => { annotationMap.set(annotation.id, structuredClone(annotation)); },
    deleteAnnotation: async (id) => { annotationMap.delete(id); },
    _maps: { bookMap, fileMap, prefMap, presetMap, annotationMap },
  };
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function setupMockGoogle() {
  let tokenClientConfig;
  let requestCalls = 0;
  let revokeCalls = 0;
  globalThis.google = {
    accounts: {
      oauth2: {
        initTokenClient(config) {
          tokenClientConfig = { ...config };
          return {
            set callback(fn) { tokenClientConfig.callback = fn; },
            get callback() { return tokenClientConfig.callback; },
            set error_callback(fn) { tokenClientConfig.error_callback = fn; },
            requestAccessToken() {
              requestCalls += 1;
              tokenClientConfig.callback({ access_token: "test-token", expires_in: 3600 });
            },
          };
        },
        revoke(_token, cb) {
          revokeCalls += 1;
          cb?.();
        },
      },
    },
  };
  return {
    get requestCalls() { return requestCalls; },
    get revokeCalls() { return revokeCalls; },
  };
}

test("initialize() does not auto-request an OAuth popup even if previously connected", async () => {
  const googleSpy = setupMockGoogle();
  const storage = createMemoryStorage({ preferences: { "drive-was-connected": true } });
  const statuses = [];
  const drive = createDriveSync({
    clientId: "test-client-id.apps.googleusercontent.com",
    storage,
    doc: { addEventListener() {} },
    onStatus: (next) => statuses.push(next),
  });

  await drive.initialize();
  assert.equal(googleSpy.requestCalls, 0);
  assert.equal(drive.connected, false);
  assert.equal(drive.wasConnected, true);
  assert.equal(statuses.at(-1).wasConnected, true);
});

test("trashBook() removes local ghost book even when Drive PATCH returns 404", async () => {
  setupMockGoogle();
  const storage = createMemoryStorage({
    books: [{ id: "drive-missing", driveFileId: "missing-id", title: "Ghost", fileName: "ghost.txt", format: "txt", hasLocalFile: false }],
  });
  const remoteChanges = [];
  let deletedInDrive = false;
  const drive = createDriveSync({
    clientId: "test-client-id.apps.googleusercontent.com",
    storage,
    doc: { addEventListener() {} },
    onRemoteBookChange: (change) => remoteChanges.push(change),
    fetchImpl: async (url, options = {}) => {
      const target = String(url);
      if (target.includes("/files/missing-id") && options.method === "PATCH") {
        deletedInDrive = true;
        return jsonResponse({ error: { message: "File not found" } }, 404);
      }
      if (target.includes("mimeType%3D%27application%2Fvnd.google-apps.folder%27")) {
        return jsonResponse({ files: [{ id: "folder-1", name: "Moushroom Books" }] });
      }
      if (target.includes("spaces=drive")) {
        return jsonResponse({
          files: deletedInDrive
            ? []
            : [{ id: "missing-id", name: "ghost.txt", mimeType: "text/plain", modifiedTime: "2026-01-01T00:00:00.000Z", size: "5" }],
        });
      }
      if (target.includes("spaces=appDataFolder")) {
        return jsonResponse({ files: [] });
      }
      if (target.includes("/upload/drive/v3/files")) {
        return jsonResponse({ id: "app-file-1" });
      }
      return jsonResponse({});
    },
  });

  await drive.initialize();
  await drive.connect();
  await drive.trashBook("drive-missing");

  assert.equal(storage._maps.bookMap.has("drive-missing"), false);
  const deletions = await storage.getPreference("drive-book-deletions");
  assert.ok(deletions["missing-id"]);
  assert.ok(remoteChanges.some((change) => change.deletedBookIds.includes("drive-missing")));
});

test("refreshDriveLibrary() deletes uncached removed books and keeps cached removed books as local", async () => {
  setupMockGoogle();
  const storage = createMemoryStorage({
    books: [
      { id: "drive-uncached", driveFileId: "gone-uncached", title: "Gone Uncached", fileName: "a.txt", format: "txt", hasLocalFile: false, source: "drive" },
      { id: "drive-cached", driveFileId: "gone-cached", title: "Gone Cached", fileName: "b.txt", format: "txt", hasLocalFile: true, source: "drive" },
    ],
    bookFiles: { "drive-cached": new Blob(["hello"]) },
  });
  const remoteChanges = [];
  const drive = createDriveSync({
    clientId: "test-client-id.apps.googleusercontent.com",
    storage,
    doc: { addEventListener() {} },
    onRemoteBookChange: (change) => remoteChanges.push(change),
    fetchImpl: async (url) => {
      const target = String(url);
      if (target.includes("mimeType%3D%27application%2Fvnd.google-apps.folder%27")) {
        return jsonResponse({ files: [{ id: "folder-1", name: "Moushroom Books" }] });
      }
      if (target.includes("spaces=drive")) {
        return jsonResponse({ files: [] });
      }
      if (target.includes("spaces=appDataFolder")) {
        return jsonResponse({ files: [] });
      }
      if (target.includes("/upload/drive/v3/files")) {
        return jsonResponse({ id: "app-file-1" });
      }
      return jsonResponse({});
    },
  });

  await drive.initialize();
  await drive.connect();

  assert.equal(storage._maps.bookMap.has("drive-uncached"), false);
  const kept = await storage.getBook("drive-cached");
  assert.equal(kept.driveFileId, null);
  assert.equal(kept.source, "local");
  assert.equal(kept.hasLocalFile, true);
  assert.ok(remoteChanges.some((change) => change.deletedBookIds.includes("drive-uncached")));
});

test("readPrivateState() merges duplicate appDataFolder files, deletes extras, and invokes onBeforeSync", async () => {
  const googleSpy = setupMockGoogle();
  const storage = createMemoryStorage({
    books: [{
      id: "drive-book-1",
      driveFileId: "file-1",
      title: "Sample",
      fileName: "sample.txt",
      format: "txt",
      hasLocalFile: true,
      position: { offset: 10 },
      progress: 0.1,
      positionUpdatedAt: "2026-01-01T00:00:00.000Z",
    }],
    bookFiles: { "drive-book-1": new Blob(["text"]) },
  });
  const deletedIds = [];
  const remoteChanges = [];
  const callOrder = [];

  const drive = createDriveSync({
    clientId: "test-client-id.apps.googleusercontent.com",
    storage,
    doc: { addEventListener() {} },
    onBeforeSync: async () => { callOrder.push("beforeSync"); },
    onRemoteBookChange: async (change) => { remoteChanges.push(change); },
    fetchImpl: async (url, options = {}) => {
      const target = String(url);
      if (target.includes("mimeType%3D%27application%2Fvnd.google-apps.folder%27")) {
        return jsonResponse({ files: [{ id: "folder-1", name: "Moushroom Books" }] });
      }
      if (target.includes("spaces=drive")) {
        callOrder.push("listDrive");
        return jsonResponse({
          files: [{ id: "file-1", name: "sample.txt", mimeType: "text/plain", modifiedTime: "2026-01-01T00:00:00.000Z", size: "4" }],
        });
      }
      if (target.includes("moushroom-state.json") && target.includes("spaces=appDataFolder")) {
        return jsonResponse({
          files: [
            { id: "state-new", modifiedTime: "2026-01-03T00:00:00.000Z" },
            { id: "state-old", modifiedTime: "2026-01-02T00:00:00.000Z" },
          ],
        });
      }
      if (target.includes("moushroom-annotations.json") && target.includes("spaces=appDataFolder")) {
        return jsonResponse({ files: [] });
      }
      if (target.includes("/files/state-new?alt=media")) {
        return jsonResponse({
          version: 1,
          positions: { "file-1": { position: { offset: 40 }, progress: 0.4, updatedAt: "2026-01-03T00:00:00.000Z" } },
          presets: { a: { id: "a", name: "Night", updatedAt: "2026-01-03T00:00:00.000Z" } },
        });
      }
      if (target.includes("/files/state-old?alt=media")) {
        return jsonResponse({
          version: 1,
          positions: { "file-1": { position: { offset: 20 }, progress: 0.2, updatedAt: "2026-01-02T00:00:00.000Z" } },
          presets: { b: { id: "b", name: "Day", updatedAt: "2026-01-02T00:00:00.000Z" } },
        });
      }
      if (target.includes("/files/state-old") && options.method === "DELETE") {
        deletedIds.push("state-old");
        return new Response(null, { status: 204 });
      }
      if (target.includes("/upload/drive/v3/files")) {
        return jsonResponse({ id: "state-new" });
      }
      return jsonResponse({});
    },
  });

  await drive.initialize();
  await drive.connect();

  assert.equal(callOrder[0], "beforeSync");
  assert.deepEqual(deletedIds, ["state-old"]);
  const presets = await storage.listPresets();
  assert.equal(presets.length, 2);
  const book = await storage.getBook("drive-book-1");
  assert.equal(book.progress, 0.4);
  assert.equal(remoteChanges[0].updatedBooks[0].id, "drive-book-1");

  await drive.disconnect();
  assert.equal(googleSpy.revokeCalls, 1);
  assert.equal(drive.connected, false);
  assert.equal(await storage.getPreference("drive-was-connected"), false);
});
