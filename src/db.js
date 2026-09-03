const DB_NAME = "Moushroom";
const DB_VERSION = 2;

let connection;

function openDatabase() {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("books")) db.createObjectStore("books", { keyPath: "id" });
      if (!db.objectStoreNames.contains("preferences")) db.createObjectStore("preferences", { keyPath: "key" });
      if (!db.objectStoreNames.contains("presets")) db.createObjectStore("presets", { keyPath: "id" });
      if (!db.objectStoreNames.contains("annotations")) db.createObjectStore("annotations", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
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
  });
}

export const listBooks = () => request("books", "readonly", (store) => store.getAll());
export const getBook = (id) => request("books", "readonly", (store) => store.get(id));
export const saveBook = (book) => request("books", "readwrite", (store) => store.put(book));
export const deleteBook = (id) => request("books", "readwrite", (store) => store.delete(id));

export async function getPreference(key) {
  return (await request("preferences", "readonly", (store) => store.get(key)))?.value;
}

export const setPreference = (key, value) => request("preferences", "readwrite", (store) => store.put({ key, value }));
export const listPresets = () => request("presets", "readonly", (store) => store.getAll());
export const savePreset = (preset) => request("presets", "readwrite", (store) => store.put(preset));
export async function listAnnotations(bookId) {
  const annotations = await request("annotations", "readonly", (store) => store.getAll());
  return bookId ? annotations.filter((annotation) => annotation.bookId === bookId) : annotations;
}
export const saveAnnotation = (annotation) => request("annotations", "readwrite", (store) => store.put(annotation));
export const deleteAnnotation = (id) => request("annotations", "readwrite", (store) => store.delete(id));
