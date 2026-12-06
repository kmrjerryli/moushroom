import * as defaultDb from "./db.js";
import { mergeAnnotationStates, mergeStates } from "./state-merge.js";

const DEFAULT_CLIENT_ID = import.meta.env?.VITE_GOOGLE_CLIENT_ID?.trim() || "";
const SCOPES = [
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/drive.appdata",
].join(" ");
const STATE_FILE = "moushroom-state.json";
const ANNOTATIONS_FILE = "moushroom-annotations.json";
const BOOKS_FOLDER = "Moushroom Books";
const DELETIONS_KEY = "drive-book-deletions";
const API = "https://www.googleapis.com/drive/v3";
const UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";

export function createDriveSync({
  onStatus,
  onLibraryChange,
  onSettingsChange,
  onAnnotationsChange,
  onBeforeSync,
  onRemoteBookChange,
  clientId = DEFAULT_CLIENT_ID,
  storage = defaultDb,
  fetchImpl = (...args) => globalThis.fetch(...args),
  doc = globalThis.document,
} = {}) {
  const activeClientId = String(clientId || "").trim();
  let tokenClient;
  let accessToken;
  let expiresAt = 0;
  let wasConnected = false;
  const privateFileIds = new Map();
  let folderId;
  let syncing = false;
  let syncAgain = false;
  let syncTimer;

  function status(message, connected = Boolean(accessToken)) {
    onStatus?.({
      message,
      connected,
      configured: Boolean(activeClientId),
      wasConnected,
    });
  }

  async function loadIdentityServices() {
    if (globalThis.google?.accounts?.oauth2) return;
    await new Promise((resolve, reject) => {
      const script = doc.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error("Google Identity Services could not be loaded."));
      doc.head.append(script);
    });
  }

  async function initialize() {
    if (!activeClientId) {
      status("Local-only mode · add VITE_GOOGLE_CLIENT_ID to enable Google Drive", false);
      return;
    }
    try {
      await loadIdentityServices();
      tokenClient = globalThis.google.accounts.oauth2.initTokenClient({
        client_id: activeClientId,
        scope: SCOPES,
        callback: () => {},
      });
      wasConnected = Boolean(await storage.getPreference("drive-was-connected"));
      status(
        wasConnected
          ? "Google Drive ready · select Connect Drive to sync"
          : "Google Drive available · not connected",
        false,
      );
    } catch (error) {
      status(error.message, false);
    }
  }

  function authorize(prompt = "consent") {
    if (!tokenClient) {
      return Promise.reject(
        new Error(activeClientId ? "Google sign-in is still loading." : "Google Drive is not configured."),
      );
    }
    return new Promise((resolve, reject) => {
      tokenClient.callback = (response) => {
        if (response.error) return reject(new Error(response.error_description || response.error));
        accessToken = response.access_token;
        expiresAt = Date.now() + Number(response.expires_in || 3600) * 1000;
        wasConnected = true;
        storage.setPreference("drive-was-connected", true).catch(() => {});
        status("Google Drive connected", true);
        sync().then(resolve, reject);
      };
      tokenClient.error_callback = () => reject(new Error("Google authorization was cancelled."));
      tokenClient.requestAccessToken({ prompt });
    });
  }

  async function connect() {
    if (accessToken && Date.now() < expiresAt - 30_000) return sync();
    return authorize(accessToken || wasConnected ? "" : "consent");
  }

  async function disconnect() {
    if (accessToken) globalThis.google?.accounts?.oauth2?.revoke?.(accessToken, () => {});
    accessToken = undefined;
    expiresAt = 0;
    folderId = undefined;
    privateFileIds.clear();
    clearTimeout(syncTimer);
    wasConnected = false;
    await storage.setPreference("drive-was-connected", false);
    status("Local-only mode · Google Drive disconnected", false);
  }

  async function driveFetch(url, options = {}) {
    if (!accessToken || Date.now() >= expiresAt) {
      accessToken = undefined;
      status("Google Drive authorization expired · reconnect to sync", false);
      const error = new Error("Google Drive authorization expired.");
      error.status = 401;
      throw error;
    }
    const response = await fetchImpl(url, {
      ...options,
      headers: { ...options.headers, Authorization: `Bearer ${accessToken}` },
    });
    if (response.status === 401) {
      accessToken = undefined;
      status("Google Drive authorization expired · reconnect to sync", false);
      const error = new Error("Google Drive authorization expired.");
      error.status = 401;
      throw error;
    }
    if (!response.ok) {
      const detail = await response.json().catch(() => null);
      const error = new Error(detail?.error?.message || `Google Drive request failed (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return response;
  }

  function queryUrl(path, params) {
    const url = new URL(`${API}${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    return url;
  }

  async function createMultipart(metadata, blob, fields = "id,name,mimeType,modifiedTime") {
    const boundary = `moushroom-${crypto.randomUUID()}`;
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
      JSON.stringify(metadata),
      `\r\n--${boundary}\r\nContent-Type: ${blob.type || "application/octet-stream"}\r\n\r\n`,
      blob,
      `\r\n--${boundary}--`,
    ]);
    const response = await driveFetch(`${UPLOAD_API}/files?uploadType=multipart&fields=${encodeURIComponent(fields)}`, {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    });
    return response.json();
  }

  async function uploadFile(metadata, blob) {
    if (blob.size <= 5 * 1024 * 1024) return createMultipart(metadata, blob);
    const started = await driveFetch(`${UPLOAD_API}/files?uploadType=resumable&fields=id%2Cname%2CmimeType%2CmodifiedTime`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": blob.type || "application/octet-stream",
        "X-Upload-Content-Length": String(blob.size),
      },
      body: JSON.stringify(metadata),
    });
    const uploadUrl = started.headers.get("Location");
    if (!uploadUrl) throw new Error("Google Drive did not start the large-file upload.");
    const completed = await driveFetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": blob.type || "application/octet-stream" },
      body: blob,
    });
    return completed.json();
  }

  async function ensureFolder() {
    if (folderId) return folderId;
    const q = `name='${BOOKS_FOLDER}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
    const response = await driveFetch(queryUrl("/files", {
      q,
      spaces: "drive",
      orderBy: "createdTime asc",
      fields: "files(id,name)",
    }));
    folderId = (await response.json()).files?.[0]?.id;
    if (!folderId) {
      const created = await driveFetch(`${API}/files?fields=id`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: BOOKS_FOLDER, mimeType: "application/vnd.google-apps.folder" }),
      });
      folderId = (await created.json()).id;
    }
    return folderId;
  }

  async function readPrivateState(name, mergeFn) {
    const q = `name='${name}' and 'appDataFolder' in parents and trashed=false`;
    const response = await driveFetch(queryUrl("/files", {
      q,
      spaces: "appDataFolder",
      orderBy: "modifiedTime desc",
      fields: "files(id,modifiedTime)",
    }));
    const files = (await response.json()).files || [];
    if (!files.length) return {};

    const parsedStates = await Promise.all(files.map(async (file) => {
      const contents = await driveFetch(`${API}/files/${encodeURIComponent(file.id)}?alt=media`);
      try {
        return await contents.json();
      } catch {
        throw new Error(`${name} is not valid JSON.`);
      }
    }));

    privateFileIds.set(name, files[0].id);

    let merged = parsedStates[0] || {};
    for (let index = 1; index < parsedStates.length; index += 1) {
      merged = mergeFn(merged, parsedStates[index] || {});
    }

    if (files.length > 1) {
      await Promise.all(
        files.slice(1).map((duplicate) =>
          driveFetch(`${API}/files/${encodeURIComponent(duplicate.id)}`, { method: "DELETE" }).catch(() => {}),
        ),
      );
    }

    return merged;
  }

  async function writePrivateState(name, state) {
    const blob = new Blob([JSON.stringify(state)], { type: "application/json" });
    const fileId = privateFileIds.get(name);
    if (!fileId) {
      privateFileIds.set(name, (await createMultipart({ name, parents: ["appDataFolder"] }, blob, "id")).id);
      return;
    }
    await driveFetch(`${UPLOAD_API}/files/${encodeURIComponent(fileId)}?uploadType=media`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: blob,
    });
  }

  async function localState() {
    const [books, settings, presets, deletedBooks] = await Promise.all([
      storage.listBooks(),
      storage.getPreference("reader-settings"),
      storage.listPresets(),
      storage.getPreference(DELETIONS_KEY),
    ]);
    const positions = {};
    for (const book of books) {
      if (book.driveFileId && book.positionUpdatedAt) {
        positions[book.driveFileId] = { position: book.position, progress: book.progress || 0, updatedAt: book.positionUpdatedAt };
      }
    }
    return {
      version: 1,
      settings: settings || null,
      positions,
      presets: Object.fromEntries(presets.map((preset) => [preset.id, preset])),
      deletedBooks: deletedBooks || {},
    };
  }

  async function tombstoneBookAnnotations(book, updatedAt = new Date().toISOString()) {
    const annotations = await storage.listAnnotations(book.id);
    await Promise.all(annotations.map((annotation) => storage.saveAnnotation({
      ...annotation,
      bookDriveFileId: book.driveFileId,
      deleted: true,
      updatedAt,
    })));
  }

  async function applyMergedState(state) {
    if (state.settings) {
      await storage.setPreference("reader-settings", state.settings);
      onSettingsChange?.(state.settings);
    }
    await Promise.all(Object.values(state.presets || {}).map((preset) => storage.savePreset(preset)));
    await storage.setPreference(DELETIONS_KEY, state.deletedBooks || {});

    const books = await storage.listBooks();
    const deletedBookIds = [];
    const updatedBooks = [];

    await Promise.all(books.map(async (book) => {
      if (book.driveFileId && state.deletedBooks?.[book.driveFileId]) {
        await tombstoneBookAnnotations(book);
        await storage.deleteBook(book.id);
        deletedBookIds.push(book.id);
        return;
      }
      const position = state.positions?.[book.driveFileId];
      if (!position || String(position.updatedAt) <= String(book.positionUpdatedAt || "")) return;
      const updated = {
        ...book,
        position: position.position,
        progress: position.progress,
        positionUpdatedAt: position.updatedAt,
      };
      await storage.saveBook(updated);
      updatedBooks.push(updated);
    }));

    return { updatedBooks, deletedBookIds };
  }

  async function localAnnotationState() {
    const [books, annotations] = await Promise.all([storage.listBooks(), storage.listAnnotations()]);
    const booksById = new Map(books.map((book) => [book.id, book]));
    const entries = {};
    for (const annotation of annotations) {
      const bookDriveFileId = annotation.bookDriveFileId || booksById.get(annotation.bookId)?.driveFileId;
      if (!bookDriveFileId) continue;
      const synced = { ...annotation, bookDriveFileId };
      delete synced.bookId;
      entries[synced.id] = synced;
    }
    return { version: 1, annotations: entries };
  }

  async function applyMergedAnnotations(state) {
    const books = await storage.listBooks();
    const booksByDriveId = new Map(books.filter((book) => book.driveFileId).map((book) => [book.driveFileId, book]));
    await Promise.all(Object.values(state.annotations || {}).map((annotation) => {
      const book = booksByDriveId.get(annotation.bookDriveFileId);
      return book ? storage.saveAnnotation({ ...annotation, bookId: book.id }) : undefined;
    }));
    await onAnnotationsChange?.();
  }

  function formatFromName(name) {
    const extension = name.split(".").pop()?.toLowerCase();
    return ["txt", "epub", "pdf"].includes(extension) ? extension : null;
  }

  async function refreshDriveLibrary() {
    const parent = await ensureFolder();
    const q = `'${parent}' in parents and trashed=false`;
    const allFiles = [];
    let pageToken;
    do {
      const params = {
        q,
        spaces: "drive",
        pageSize: "1000",
        fields: "nextPageToken,files(id,name,mimeType,modifiedTime,size)",
      };
      if (pageToken) params.pageToken = pageToken;
      const response = await driveFetch(queryUrl("/files", params));
      const payload = await response.json();
      allFiles.push(...(payload.files || []));
      pageToken = payload.nextPageToken;
    } while (pageToken);

    const seenDriveIds = new Set(allFiles.map((file) => file.id));
    const [books, deletedBooks] = await Promise.all([storage.listBooks(), storage.getPreference(DELETIONS_KEY)]);

    for (const file of allFiles) {
      const format = formatFromName(file.name);
      if (!format || deletedBooks?.[file.id]) continue;
      const existing = books.find((book) => book.driveFileId === file.id);
      if (existing) continue;
      await storage.saveBook({
        id: `drive-${file.id}`,
        driveFileId: file.id,
        title: file.name.replace(/\.[^.]+$/, ""),
        fileName: file.name,
        format,
        mimeType: file.mimeType,
        fileSize: Number(file.size) || 0,
        hasLocalFile: false,
        source: "drive",
        progress: 0,
        position: null,
        addedAt: file.modifiedTime,
        lastOpened: null,
      });
    }

    const externallyRemovedBookIds = [];
    for (const book of books) {
      if (!book.driveFileId || seenDriveIds.has(book.driveFileId)) continue;
      const hasLocal = Boolean(book.hasLocalFile || (await storage.getBookFile(book.id)));
      if (hasLocal) {
        await storage.saveBook({
          ...book,
          driveFileId: null,
          source: "local",
          hasLocalFile: true,
        });
      } else {
        await tombstoneBookAnnotations(book);
        await storage.deleteBook(book.id);
        externallyRemovedBookIds.push(book.id);
      }
    }

    return externallyRemovedBookIds;
  }

  async function sync() {
    if (!accessToken) return;
    if (syncing) {
      syncAgain = true;
      return;
    }
    syncing = true;
    status("Synchronizing with Google Drive…");
    try {
      await onBeforeSync?.();
      await ensureFolder();
      const externallyRemovedBookIds = await refreshDriveLibrary();
      const merged = mergeStates(await localState(), await readPrivateState(STATE_FILE, mergeStates));
      const { updatedBooks, deletedBookIds } = await applyMergedState(merged);
      await writePrivateState(STATE_FILE, merged);
      const mergedAnnotations = mergeAnnotationStates(
        await localAnnotationState(),
        await readPrivateState(ANNOTATIONS_FILE, mergeAnnotationStates),
      );
      await applyMergedAnnotations(mergedAnnotations);
      await writePrivateState(ANNOTATIONS_FILE, mergedAnnotations);
      const allDeletedIds = [...new Set([...externallyRemovedBookIds, ...deletedBookIds])];
      if (updatedBooks.length || allDeletedIds.length) {
        await onRemoteBookChange?.({ updatedBooks, deletedBookIds: allDeletedIds });
      }
      status(`Google Drive synchronized · ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
      await onLibraryChange?.();
    } catch (error) {
      status(`Sync paused · ${error.message}`, Boolean(accessToken));
      throw error;
    } finally {
      syncing = false;
      if (syncAgain) {
        syncAgain = false;
        sync().catch(() => {});
      }
    }
  }

  function syncSoon() {
    if (!accessToken) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => sync().catch(() => {}), 5000);
  }

  async function uploadBook(id) {
    const [book, file] = await Promise.all([storage.getBook(id), storage.getBookFile(id)]);
    if (!book || !file) throw new Error("The local book file is missing.");
    const parent = await ensureFolder();
    status(`Uploading “${book.title}”…`);
    const uploaded = await uploadFile({ name: book.fileName, parents: [parent] }, file);
    await storage.saveBook({
      ...book,
      driveFileId: uploaded.id,
      source: "drive",
      cloudUpdatedAt: uploaded.modifiedTime,
      hasLocalFile: true,
    });
    await sync();
    return uploaded;
  }

  async function downloadBook(id) {
    const book = await storage.getBook(id);
    if (!book?.driveFileId) throw new Error("This book is not available in Google Drive.");
    status(`Downloading “${book.title}”…`);
    const response = await driveFetch(`${API}/files/${encodeURIComponent(book.driveFileId)}?alt=media`);
    const file = await response.blob();
    await storage.saveBookFile(id, file);
    const cached = {
      ...book,
      mimeType: file.type || book.mimeType,
      fileSize: file.size || book.fileSize || 0,
      hasLocalFile: true,
      source: "drive",
    };
    await storage.saveBook(cached);
    status("Google Drive connected");
    await onLibraryChange?.();
    return { book: cached, file };
  }

  async function trashBook(id) {
    const book = await storage.getBook(id);
    if (!book?.driveFileId) throw new Error("This book is not stored in Google Drive.");
    status(`Moving “${book.title}” to Google Drive Trash…`);
    try {
      await driveFetch(`${API}/files/${encodeURIComponent(book.driveFileId)}?fields=id%2Ctrashed`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trashed: true }),
      });
    } catch (error) {
      if (error?.status !== 404) throw error;
    }
    const deletedBooks = (await storage.getPreference(DELETIONS_KEY)) || {};
    const deletedAt = new Date().toISOString();
    await storage.setPreference(DELETIONS_KEY, {
      ...deletedBooks,
      [book.driveFileId]: { updatedAt: deletedAt },
    });
    await tombstoneBookAnnotations(book, deletedAt);
    await storage.deleteBook(book.id);
    await onRemoteBookChange?.({ updatedBooks: [], deletedBookIds: [book.id] });
    await onLibraryChange?.();
    await sync();
  }

  doc?.addEventListener?.("visibilitychange", () => {
    if (doc.visibilityState === "visible" && accessToken) sync().catch(() => {});
  });

  return {
    initialize,
    connect,
    disconnect,
    sync,
    syncSoon,
    uploadBook,
    downloadBook,
    trashBook,
    get connected() { return Boolean(accessToken); },
    get configured() { return Boolean(activeClientId); },
    get wasConnected() { return wasConnected; },
  };
}
