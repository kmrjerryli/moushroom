import { deleteBook, getBook, getPreference, listAnnotations, listBooks, listPresets, saveAnnotation, saveBook, savePreset, setPreference } from "./db.js";
import { mergeAnnotationStates, mergeStates } from "./state-merge.js";

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim();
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

export function createDriveSync({ onStatus, onLibraryChange, onSettingsChange, onAnnotationsChange }) {
  let tokenClient;
  let accessToken;
  let expiresAt = 0;
  const privateFileIds = new Map();
  let folderId;
  let syncing = false;
  let syncAgain = false;
  let syncTimer;

  function status(message, connected = Boolean(accessToken)) {
    onStatus({ message, connected, configured: Boolean(CLIENT_ID) });
  }

  async function loadIdentityServices() {
    if (globalThis.google?.accounts?.oauth2) return;
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error("Google Identity Services could not be loaded."));
      document.head.append(script);
    });
  }

  async function initialize() {
    if (!CLIENT_ID) {
      status("Local-only mode · add VITE_GOOGLE_CLIENT_ID to enable Google Drive", false);
      return;
    }
    try {
      await loadIdentityServices();
      tokenClient = google.accounts.oauth2.initTokenClient({ client_id: CLIENT_ID, scope: SCOPES, callback: () => {} });
      status("Google Drive available · not connected", false);
      if (await getPreference("drive-was-connected")) await authorize("").catch(() => status("Google Drive needs reconnection", false));
    } catch (error) {
      status(error.message, false);
    }
  }

  function authorize(prompt = "consent") {
    if (!tokenClient) return Promise.reject(new Error(CLIENT_ID ? "Google sign-in is still loading." : "Google Drive is not configured."));
    return new Promise((resolve, reject) => {
      tokenClient.callback = (response) => {
        if (response.error) return reject(new Error(response.error_description || response.error));
        accessToken = response.access_token;
        expiresAt = Date.now() + Number(response.expires_in || 3600) * 1000;
        setPreference("drive-was-connected", true).catch(() => {});
        status("Google Drive connected");
        sync().then(resolve, reject);
      };
      tokenClient.error_callback = () => reject(new Error("Google authorization was cancelled."));
      tokenClient.requestAccessToken({ prompt });
    });
  }

  async function connect() {
    if (accessToken && Date.now() < expiresAt - 30_000) return sync();
    return authorize(accessToken ? "" : "consent");
  }

  async function disconnect() {
    if (accessToken) google.accounts.oauth2.revoke(accessToken, () => {});
    accessToken = undefined;
    expiresAt = 0;
    await setPreference("drive-was-connected", false);
    status("Local-only mode · Google Drive disconnected", false);
  }

  async function driveFetch(url, options = {}) {
    if (!accessToken || Date.now() >= expiresAt) {
      accessToken = undefined;
      status("Google Drive authorization expired · reconnect to sync", false);
      throw new Error("Google Drive authorization expired.");
    }
    const response = await fetch(url, {
      ...options,
      headers: { ...options.headers, Authorization: `Bearer ${accessToken}` },
    });
    if (response.status === 401) {
      accessToken = undefined;
      status("Google Drive authorization expired · reconnect to sync", false);
      throw new Error("Google Drive authorization expired.");
    }
    if (!response.ok) {
      const detail = await response.json().catch(() => null);
      throw new Error(detail?.error?.message || `Google Drive request failed (${response.status}).`);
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
    const response = await driveFetch(queryUrl("/files", { q, spaces: "drive", fields: "files(id,name)" }));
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

  async function readPrivateState(name) {
    const q = `name='${name}' and 'appDataFolder' in parents and trashed=false`;
    const response = await driveFetch(queryUrl("/files", { q, spaces: "appDataFolder", fields: "files(id)" }));
    const fileId = (await response.json()).files?.[0]?.id;
    if (!fileId) return {};
    privateFileIds.set(name, fileId);
    const contents = await driveFetch(`${API}/files/${fileId}?alt=media`);
    try {
      return await contents.json();
    } catch {
      throw new Error(`${name} is not valid JSON.`);
    }
  }

  async function writePrivateState(name, state) {
    const blob = new Blob([JSON.stringify(state)], { type: "application/json" });
    const fileId = privateFileIds.get(name);
    if (!fileId) {
      privateFileIds.set(name, (await createMultipart({ name, parents: ["appDataFolder"] }, blob, "id")).id);
      return;
    }
    await driveFetch(`${UPLOAD_API}/files/${fileId}?uploadType=media`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: blob,
    });
  }

  async function localState() {
    const [books, settings, presets, deletedBooks] = await Promise.all([
      listBooks(),
      getPreference("reader-settings"),
      listPresets(),
      getPreference(DELETIONS_KEY),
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

  async function applyMergedState(state) {
    if (state.settings) {
      await setPreference("reader-settings", state.settings);
      onSettingsChange(state.settings);
    }
    await Promise.all(Object.values(state.presets || {}).map(savePreset));
    await setPreference(DELETIONS_KEY, state.deletedBooks || {});
    const books = await listBooks();
    await Promise.all(books.map(async (book) => {
      if (book.driveFileId && state.deletedBooks?.[book.driveFileId]) {
        await tombstoneBookAnnotations(book);
        return deleteBook(book.id);
      }
      const position = state.positions?.[book.driveFileId];
      if (!position || String(position.updatedAt) <= String(book.positionUpdatedAt || "")) return undefined;
      return saveBook({ ...book, position: position.position, progress: position.progress, positionUpdatedAt: position.updatedAt });
    }));
  }

  async function localAnnotationState() {
    const [books, annotations] = await Promise.all([listBooks(), listAnnotations()]);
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
    const books = await listBooks();
    const booksByDriveId = new Map(books.filter((book) => book.driveFileId).map((book) => [book.driveFileId, book]));
    await Promise.all(Object.values(state.annotations || {}).map((annotation) => {
      const book = booksByDriveId.get(annotation.bookDriveFileId);
      return book ? saveAnnotation({ ...annotation, bookId: book.id }) : undefined;
    }));
    await onAnnotationsChange?.();
  }

  async function tombstoneBookAnnotations(book, updatedAt = new Date().toISOString()) {
    const annotations = await listAnnotations(book.id);
    await Promise.all(annotations.map((annotation) => saveAnnotation({
      ...annotation,
      bookDriveFileId: book.driveFileId,
      deleted: true,
      updatedAt,
    })));
  }

  function formatFromName(name) {
    const extension = name.split(".").pop()?.toLowerCase();
    return ["txt", "epub", "pdf"].includes(extension) ? extension : null;
  }

  async function refreshDriveLibrary() {
    const parent = await ensureFolder();
    const q = `'${parent}' in parents and trashed=false`;
    const response = await driveFetch(queryUrl("/files", {
      q,
      spaces: "drive",
      pageSize: "1000",
      fields: "files(id,name,mimeType,modifiedTime,size)",
    }));
    const files = (await response.json()).files || [];
    const [books, deletedBooks] = await Promise.all([listBooks(), getPreference(DELETIONS_KEY)]);
    for (const file of files) {
      const format = formatFromName(file.name);
      if (!format || deletedBooks?.[file.id]) continue;
      const existing = books.find((book) => book.driveFileId === file.id);
      if (existing) continue;
      await saveBook({
        id: `drive-${file.id}`,
        driveFileId: file.id,
        title: file.name.replace(/\.[^.]+$/, ""),
        fileName: file.name,
        format,
        mimeType: file.mimeType,
        file: null,
        source: "drive",
        progress: 0,
        position: null,
        addedAt: file.modifiedTime,
        lastOpened: null,
      });
    }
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
      await ensureFolder();
      await refreshDriveLibrary();
      const merged = mergeStates(await localState(), await readPrivateState(STATE_FILE));
      await applyMergedState(merged);
      await writePrivateState(STATE_FILE, merged);
      const mergedAnnotations = mergeAnnotationStates(await localAnnotationState(), await readPrivateState(ANNOTATIONS_FILE));
      await applyMergedAnnotations(mergedAnnotations);
      await writePrivateState(ANNOTATIONS_FILE, mergedAnnotations);
      status(`Google Drive synchronized · ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
      await onLibraryChange();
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
    const book = await getBook(id);
    if (!book?.file) throw new Error("The local book file is missing.");
    const parent = await ensureFolder();
    status(`Uploading “${book.title}”…`);
    const uploaded = await uploadFile({ name: book.fileName, parents: [parent] }, book.file);
    await saveBook({ ...book, driveFileId: uploaded.id, source: "drive", cloudUpdatedAt: uploaded.modifiedTime });
    await sync();
    return uploaded;
  }

  async function downloadBook(id) {
    const book = await getBook(id);
    if (!book?.driveFileId) throw new Error("This book is not available in Google Drive.");
    status(`Downloading “${book.title}”…`);
    const response = await driveFetch(`${API}/files/${book.driveFileId}?alt=media`);
    const file = await response.blob();
    const cached = { ...book, file, mimeType: file.type || book.mimeType, source: "drive" };
    await saveBook(cached);
    status("Google Drive connected");
    await onLibraryChange();
    return cached;
  }

  async function trashBook(id) {
    const book = await getBook(id);
    if (!book?.driveFileId) throw new Error("This book is not stored in Google Drive.");
    status(`Moving “${book.title}” to Google Drive Trash…`);
    await driveFetch(`${API}/files/${encodeURIComponent(book.driveFileId)}?fields=id%2Ctrashed`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trashed: true }),
    });
    const deletedBooks = (await getPreference(DELETIONS_KEY)) || {};
    const deletedAt = new Date().toISOString();
    await setPreference(DELETIONS_KEY, {
      ...deletedBooks,
      [book.driveFileId]: { updatedAt: deletedAt },
    });
    await tombstoneBookAnnotations(book, deletedAt);
    await deleteBook(book.id);
    await onLibraryChange();
    await sync();
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && accessToken) sync().catch(() => {});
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
    get configured() { return Boolean(CLIENT_ID); },
  };
}
