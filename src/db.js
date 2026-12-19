import { isDatabaseVersionError } from "./recovery.js";

const DB_NAME = "Moushroom";
const DB_VERSION = 3;

let connection;
let versionErrorHandler;

export function setVersionErrorHandler(handler) {
  versionErrorHandler = handler;
}

function openDatabase() {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => {
      connection = undefined;
      if (isDatabaseVersionError(request.error) && versionErrorHandler) {
        versionErrorHandler(request.error);
      }
      reject(request.error);
    };
    request.onupgradeneeded = (event) => {
      const db = request.result;
      const transaction = request.transaction;
      if (!db.objectStoreNames.contains("books")) db.createObjectStore("books", { keyPath: "id" });
      if (!db.objectStoreNames.contains("bookFiles")) db.createObjectStore("bookFiles", { keyPath: "id" });
      if (!db.objectStoreNames.contains("epubLocations")) db.createObjectStore("epubLocations", { keyPath: "id" });
      if (!db.objectStoreNames.contains("preferences")) db.createObjectStore("preferences", { keyPath: "key" });
      if (!db.objectStoreNames.contains("presets")) db.createObjectStore("presets", { keyPath: "id" });

      const annotationsStore = db.objectStoreNames.contains("annotations")
        ? transaction.objectStore("annotations")
        : db.createObjectStore("annotations", { keyPath: "id" });
      if (!annotationsStore.indexNames.contains("byBook")) {
        annotationsStore.createIndex("byBook", "bookId", { unique: false });
      }

      if (event.oldVersion > 0 && event.oldVersion < 3) {
        const booksStore = transaction.objectStore("books");
        const bookFilesStore = transaction.objectStore("bookFiles");
        booksStore.openCursor().onsuccess = (cursorEvent) => {
          const cursor = cursorEvent.target.result;
          if (!cursor) return;
          const record = cursor.value;
          if (record.file) {
            bookFilesStore.put({ id: record.id, file: record.file });
            record.hasLocalFile = true;
            record.fileSize = record.file.size ?? record.file.byteLength ?? record.fileSize ?? 0;
          } else {
            record.hasLocalFile = Boolean(record.hasLocalFile);
          }
          delete record.file;
          cursor.update(record);
          cursor.continue();
        };
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        connection = undefined;
      };
      resolve(db);
    };
  });
  return connection;
}

async function request(storeName, mode, action) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const storeRequest = action(transaction.objectStore(storeName));
    storeRequest.onsuccess = () => resolve(storeRequest.result);
    storeRequest.onerror = () => reject(storeRequest.error);
    transaction.onerror = () => reject(transaction.error);
  });
}

async function runTransaction(storeNames, mode, action) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeNames, mode);
    let result;
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("IndexedDB transaction aborted."));
    result = action(transaction);
  });
}

function isBinaryBlob(value) {
  return value instanceof Blob || value instanceof ArrayBuffer || ArrayBuffer.isView(value);
}

export const listBooks = () => request("books", "readonly", (store) => store.getAll());
export const getBook = (id) => request("books", "readonly", (store) => store.get(id));

export async function getBookFile(id) {
  const entry = await request("bookFiles", "readonly", (store) => store.get(id));
  return entry?.file ?? null;
}

export function saveBook(book, fileBlob) {
  const { file: inlineFile, ...meta } = book;
  const blob = fileBlob !== undefined ? fileBlob : inlineFile;

  if (isBinaryBlob(blob)) {
    const fileSize = blob.size ?? blob.byteLength ?? meta.fileSize ?? 0;
    const saved = { ...meta, hasLocalFile: true, fileSize };
    return runTransaction(["books", "bookFiles"], "readwrite", (tx) => {
      tx.objectStore("books").put(saved);
      tx.objectStore("bookFiles").put({ id: saved.id, file: blob });
      return saved;
    });
  }

  if (blob === null) {
    const saved = { ...meta, hasLocalFile: false };
    return runTransaction(["books", "bookFiles"], "readwrite", (tx) => {
      tx.objectStore("books").put(saved);
      tx.objectStore("bookFiles").delete(saved.id);
      return saved;
    });
  }

  const saved = { ...meta, hasLocalFile: Boolean(meta.hasLocalFile) };
  return request("books", "readwrite", (store) => store.put(saved));
}

export function saveBookFile(id, fileBlob) {
  const fileSize = fileBlob.size ?? fileBlob.byteLength ?? 0;
  return runTransaction(["books", "bookFiles"], "readwrite", (tx) => {
    const booksStore = tx.objectStore("books");
    tx.objectStore("bookFiles").put({ id, file: fileBlob });
    booksStore.get(id).onsuccess = (event) => {
      const existing = event.target.result;
      if (existing) booksStore.put({ ...existing, hasLocalFile: true, fileSize });
    };
  });
}

export function removeBookFile(id) {
  return runTransaction(["books", "bookFiles"], "readwrite", (tx) => {
    const booksStore = tx.objectStore("books");
    tx.objectStore("bookFiles").delete(id);
    booksStore.get(id).onsuccess = (event) => {
      const existing = event.target.result;
      if (existing) booksStore.put({ ...existing, hasLocalFile: false });
    };
  });
}

export function deleteBook(id) {
  return runTransaction(["books", "bookFiles", "epubLocations"], "readwrite", (tx) => {
    tx.objectStore("books").delete(id);
    tx.objectStore("bookFiles").delete(id);
    tx.objectStore("epubLocations").delete(id);
  });
}

export const getEpubLocations = (id) => request("epubLocations", "readonly", (store) => store.get(id));
export const saveEpubLocations = (entry) => request("epubLocations", "readwrite", (store) => store.put(entry));

export async function getPreference(key) {
  return (await request("preferences", "readonly", (store) => store.get(key)))?.value;
}

export const setPreference = (key, value) => request("preferences", "readwrite", (store) => store.put({ key, value }));
export const listPresets = () => request("presets", "readonly", (store) => store.getAll());
export const savePreset = (preset) => request("presets", "readwrite", (store) => store.put(preset));

export async function listAnnotations(bookId) {
  if (bookId) {
    return request("annotations", "readonly", (store) => store.index("byBook").getAll(bookId));
  }
  return request("annotations", "readonly", (store) => store.getAll());
}

export const saveAnnotation = (annotation) => request("annotations", "readwrite", (store) => store.put(annotation));
export const deleteAnnotation = (id) => request("annotations", "readwrite", (store) => store.delete(id));
