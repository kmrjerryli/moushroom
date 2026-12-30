import "./styles.css";
import { createAnnotationsController } from "./annotations-ui.js";
import {
  deleteAnnotation,
  deleteBook,
  getBook,
  getBookFile,
  getPreference,
  listAnnotations,
  listBooks,
  listPresets,
  removeBookFile,
  saveBook,
  savePreset,
  setPreference,
  setVersionErrorHandler,
} from "./db.js";
import { bindBackdropClose, closeModal, confirmDialog, openModal, promptDialog, showToast } from "./dialogs.js";
import { createDriveSync } from "./drive.js";
import { createEpubReader } from "./epub-reader.js";
import { createPdfReader } from "./pdf-reader.js";
import { isDatabaseVersionError, recoverFromVersionError, registerServiceWorker } from "./recovery.js";
import { createTxtReader } from "./txt-reader.js";

const FONT_MIGRATIONS = {
  "Georgia, 'Times New Roman', serif":
    "Georgia, 'Times New Roman', 'Songti SC', 'STSong', 'Noto Serif CJK SC', 'Source Han Serif SC', serif",
  "Charter, 'Bitstream Charter', Georgia, serif":
    "Charter, 'Bitstream Charter', Georgia, 'Songti SC', 'STSong', 'Noto Serif CJK SC', serif",
  "system-ui, -apple-system, sans-serif":
    "system-ui, -apple-system, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif",
  "ui-monospace, SFMono-Regular, Menlo, monospace":
    "ui-monospace, SFMono-Regular, Menlo, 'PingFang SC', 'Noto Sans Mono CJK SC', monospace",
};

const THEME_COLORS = {
  light: { textColor: "#2f332f", backgroundColor: "#f7f3e9", chrome: "#f2efe7" },
  dark: { textColor: "#eee6d4", backgroundColor: "#17211d", chrome: "#17211d" },
  sepia: { textColor: "#443b2f", backgroundColor: "#eee2c8", chrome: "#e8ddc5" },
};

const DEFAULTS = {
  theme: "dark",
  fontFamily: FONT_MIGRATIONS["Georgia, 'Times New Roman', serif"],
  fontSize: 20,
  textColor: THEME_COLORS.dark.textColor,
  backgroundColor: THEME_COLORS.dark.backgroundColor,
  lineHeight: 1.75,
  paragraphSpacing: 0.9,
  columnWidth: 720,
  margins: 28,
  txtMode: "pages",
  pdfZoom: 1,
  pdfBrightness: 100,
  pdfNight: false,
};

const READER_CHROME_HIDE_MS = 2400;

const views = [...document.querySelectorAll(".view")];
const welcomeView = document.querySelector("#welcome-view");
const libraryView = document.querySelector("#library-view");
const readerView = document.querySelector("#reader-view");
const settingsDialog = document.querySelector("#settings-dialog");
const bookGrid = document.querySelector("#book-grid");
const fileInput = document.querySelector("#file-input");
const driveButton = document.querySelector("#drive-button");
const driveDisconnect = document.querySelector("#drive-disconnect");
const driveStatus = document.querySelector("#drive-status");
const readerTitle = document.querySelector("#reader-title");
const readerProgress = document.querySelector("#reader-progress");
const readerContents = document.querySelector("#reader-contents");
const readerAnnotations = document.querySelector("#reader-annotations");
const readerChrome = document.querySelector("#reader-chrome");
const readerStage = document.querySelector("#reader-stage");
const readerLocation = document.querySelector("#reader-location");
const readerLocationText = document.querySelector("#reader-location-text");
const readerFooterProgress = document.querySelector("#reader-footer-progress");
const textReaderEl = document.querySelector("#text-reader");
const textContentEl = document.querySelector("#text-content");
const epubReaderEl = document.querySelector("#epub-reader");
const pdfReaderEl = document.querySelector("#pdf-reader");
const pdfControls = document.querySelector("#pdf-controls");
const pdfPageWrap = document.querySelector("#pdf-page-wrap");
const pdfCanvas = document.querySelector("#pdf-canvas");
const pdfTextLayer = document.querySelector("#pdf-text-layer");
const contentsDialog = document.querySelector("#contents-dialog");
const contentsList = document.querySelector("#contents-list");
const annotationsDialog = document.querySelector("#annotations-dialog");
const annotationsList = document.querySelector("#annotations-list");
const annotationsCount = document.querySelector("#annotations-count");
const selectionActions = document.querySelector("#selection-actions");
const selectionInstruction = document.querySelector("#selection-instruction");
const selectionHighlight = document.querySelector("#selection-highlight");
const selectionUnderline = document.querySelector("#selection-underline");
const selectionReanchorApply = document.querySelector("#selection-reanchor-apply");
const skipLink = document.querySelector(".skip-link");

let settings;
let saveSettingsTimer;
let currentBook;
let pendingPosition;
let positionTimer;
let readerChromeTimer;
let ignoreReaderTap = false;
let lastChromePointerMove = 0;
let driveState = { connected: false, configured: false, wasConnected: false };

function now() {
  return new Date().toISOString();
}

function migrateSettings(raw) {
  if (!raw) return { ...DEFAULTS };
  const merged = { ...DEFAULTS, ...raw };
  if (FONT_MIGRATIONS[merged.fontFamily]) {
    merged.fontFamily = FONT_MIGRATIONS[merged.fontFamily];
  }
  return merged;
}

function showView(view) {
  for (const candidate of views) candidate.classList.toggle("active", candidate === view);
  document.title = view === readerView && currentBook ? `${currentBook.title} · Moushroom` : "Moushroom · 书菌";
  skipLink.href = view === welcomeView ? "#welcome-main" : view === libraryView ? "#library-main-content" : "#reader-stage";
}

function formatProgress(value) {
  return `${Math.round(Math.max(0, Math.min(1, value || 0)) * 100)}%`;
}

function selectionContext(source, start, end, length = 180) {
  return {
    quote: source.slice(start, end),
    prefix: source.slice(Math.max(0, start - length), start),
    suffix: source.slice(end, end + length),
  };
}

function button(label, className, action) {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = label;
  if (className) element.className = className;
  element.addEventListener("click", action);
  return element;
}

function updateReaderProgress(progress, detail) {
  const label = detail || formatProgress(progress);
  readerProgress.textContent = label;
  readerFooterProgress.textContent = label;
}

function hideReaderChrome() {
  clearTimeout(readerChromeTimer);
  if (
    !readerView.classList.contains("active")
    || settingsDialog.open
    || contentsDialog.open
    || annotationsDialog.open
    || annotations.selectionDraft
    || annotations.mode
    || readerChrome.contains(document.activeElement)
  ) {
    return;
  }
  readerChrome.classList.add("reader-chrome-hidden");
  readerChrome.setAttribute("aria-hidden", "true");
}

function showReaderChrome({ autoHide = true } = {}) {
  clearTimeout(readerChromeTimer);
  readerChrome.classList.remove("reader-chrome-hidden");
  readerChrome.removeAttribute("aria-hidden");
  if (
    autoHide
    && currentBook
    && readerView.classList.contains("active")
    && !settingsDialog.open
    && !contentsDialog.open
    && !annotationsDialog.open
    && !annotations.selectionDraft
    && !annotations.mode
  ) {
    readerChromeTimer = setTimeout(hideReaderChrome, READER_CHROME_HIDE_MS);
  }
}

function toggleReaderChrome() {
  if (annotations.selectionDraft || annotations.mode) return;
  if (ignoreReaderTap) {
    ignoreReaderTap = false;
    return;
  }
  if (readerChrome.classList.contains("reader-chrome-hidden")) showReaderChrome();
  else hideReaderChrome();
}

function revealChromeForMouse(event) {
  if (event.pointerType && event.pointerType !== "mouse") return;
  const time = performance.now();
  if (time - lastChromePointerMove < 180) return;
  lastChromePointerMove = time;
  showReaderChrome();
}

function queuePosition(position, progress) {
  if (!currentBook) return;
  pendingPosition = { bookId: currentBook.id, position, progress: Math.max(0, Math.min(1, progress || 0)) };
  updateReaderProgress(pendingPosition.progress);
  clearTimeout(positionTimer);
  positionTimer = setTimeout(() => flushPosition().catch((error) => showToast(error.message)), 700);
}

async function flushPosition() {
  clearTimeout(positionTimer);
  if (!pendingPosition || !currentBook || pendingPosition.bookId !== currentBook.id) return;
  const change = pendingPosition;
  pendingPosition = null;
  currentBook = {
    ...currentBook,
    position: change.position,
    progress: change.progress,
    positionUpdatedAt: now(),
    lastOpened: now(),
  };
  await saveBook(currentBook);
  drive.syncSoon();
}

function flushSettingsSave() {
  if (!saveSettingsTimer) return;
  clearTimeout(saveSettingsTimer);
  saveSettingsTimer = undefined;
  setPreference("reader-settings", settings).then(() => drive.syncSoon()).catch(() => {});
}

function scheduleSettingsSave() {
  clearTimeout(saveSettingsTimer);
  saveSettingsTimer = setTimeout(() => {
    saveSettingsTimer = undefined;
    setPreference("reader-settings", settings).then(() => drive.syncSoon()).catch((error) => showToast(error.message));
  }, 250);
}

const txtReader = createTxtReader({
  textReader: textReaderEl,
  textContent: textContentEl,
  readerLocation,
  readerLocationText,
  formatProgress,
  selectionContext,
  onProgress: updateReaderProgress,
  onQueuePosition: queuePosition,
  onSelectionDraft: (draft) => annotations.acceptSelectionDraft(draft),
  onClearSelection: () => annotations.clearSelectionDraft(),
  onError: (error) => showToast(error.message),
});

const epubReader = createEpubReader({
  epubReader: epubReaderEl,
  readerLocation,
  readerLocationText,
  formatProgress,
  onQueuePosition: queuePosition,
  onSelectionDraft: (draft) => annotations.acceptSelectionDraft(draft),
  onAnnotationActivate: (id) => annotations.open(id).catch((error) => showToast(error.message)),
  onContentsReady: (hasToc) => {
    if (currentBook?.format === "epub") readerContents.hidden = !hasToc;
  },
  onToggleChrome: toggleReaderChrome,
  onRevealChrome: revealChromeForMouse,
  onKeyUp: handleReaderKey,
  onSwipe: handleSwipe,
});

const pdfReader = createPdfReader({
  pdfReader: pdfReaderEl,
  pdfPageWrap,
  pdfCanvas,
  pdfTextLayer,
  pdfPageInput: document.querySelector("#pdf-page"),
  pdfPageCountEl: document.querySelector("#pdf-page-count"),
  pdfZoomLabelEl: document.querySelector("#pdf-zoom-label"),
  pdfBrightnessEl: document.querySelector("#pdf-brightness"),
  pdfNightEl: document.querySelector("#pdf-night"),
  pdfNightWarningEl: document.querySelector("#pdf-night-warning"),
  readerLocation,
  readerLocationText,
  formatProgress,
  onProgress: updateReaderProgress,
  onQueuePosition: queuePosition,
  onOutlinesReady: (hasOutlines) => {
    if (currentBook?.format === "pdf") readerContents.hidden = !hasOutlines;
  },
});

const annotations = createAnnotationsController({
  annotationsDialog,
  annotationsList,
  annotationsCount,
  selectionActions,
  selectionInstruction,
  selectionHighlight,
  selectionUnderline,
  selectionReanchorApply,
  makeButton: button,
  getCurrentBook: () => currentBook,
  getSettings: () => settings,
  getTxtReader: () => txtReader,
  getEpubReader: () => epubReader,
  onBeforeOpenDialog: () => {
    closeModal(settingsDialog);
    closeModal(contentsDialog);
  },
  onFocusReader: focusReader,
  onShowChrome: showReaderChrome,
  onScheduleSync: () => drive.syncSoon(),
  showToast,
  confirmDialog,
  openModal,
  closeModal,
  formatProgress,
});

const drive = createDriveSync({
  onStatus(next) {
    driveState = next;
    driveStatus.textContent = next.message;
    const label = next.connected ? "Sync Drive" : "Connect Drive";
    driveButton.querySelector(".btn-label").textContent = label;
    driveButton.setAttribute("aria-label", label);
    driveButton.disabled = !next.configured;
    driveDisconnect.hidden = !next.connected && !next.wasConnected;
    renderLibrary().catch(() => {});
  },
  onLibraryChange: renderLibrary,
  onSettingsChange(nextSettings) {
    settings = migrateSettings(nextSettings);
    applySettings({ refreshForm: settingsDialog.open });
    if (settingsDialog.open) renderPresets();
  },
  async onAnnotationsChange() {
    await annotations.syncReloaded();
  },
  async onBeforeSync() {
    await flushPosition();
    flushSettingsSave();
  },
  async onRemoteBookChange({ updatedBooks, deletedBookIds }) {
    if (!currentBook) return;
    if (deletedBookIds.includes(currentBook.id)) {
      pendingPosition = null;
      clearTimeout(positionTimer);
      showToast("This book was removed from Google Drive.");
      await returnToLibrary({ flush: false });
      return;
    }
    const updated = updatedBooks.find((candidate) => candidate.id === currentBook.id);
    if (updated) {
      currentBook = { ...currentBook, ...updated };
    }
  },
});

function applySettings({ refreshForm = false } = {}) {
  const textOffset = currentBook?.format === "txt" && txtReader.hasSource ? txtReader.getOffset() : null;
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.style.setProperty("--reader-font", settings.fontFamily);
  root.style.setProperty("--reader-size", `${settings.fontSize}px`);
  root.style.setProperty("--reader-fg", settings.textColor);
  root.style.setProperty("--reader-bg", settings.backgroundColor);
  root.style.setProperty("--reader-line", settings.lineHeight);
  root.style.setProperty("--reader-paragraph", `${settings.paragraphSpacing}em`);
  root.style.setProperty("--reader-width", `${settings.columnWidth}px`);
  root.style.setProperty("--reader-margin", `${settings.margins}px`);
  epubReaderEl.style.maxWidth = `${settings.columnWidth + settings.margins * 2}px`;
  document.querySelector('meta[name="theme-color"]').content = THEME_COLORS[settings.theme]?.chrome || settings.backgroundColor;
  pdfReader.applyFilters(settings);
  epubReader.applyTheme(settings);
  epubReader.renderAnnotations(annotations.list, annotations.unavailableIds, settings);
  if (epubReader.isActive) requestAnimationFrame(() => epubReader.resize());
  if (textOffset !== null) txtReader.scheduleLayout(textOffset, settings, annotations.list, annotations.unavailableIds);
  if (refreshForm) populateSettingsForm();
}

function updateSetting(key, value) {
  settings = { ...settings, [key]: value, updatedAt: now() };
  applySettings();
  scheduleSettingsSave();
}

function statusFor(book) {
  if (!book.driveFileId) return "Local only";
  return book.hasLocalFile ? "Stored in Google Drive · cached" : "Stored in Google Drive · not cached";
}

async function renderLibrary() {
  const books = (await listBooks()).sort((a, b) => String(b.lastOpened || b.addedAt).localeCompare(String(a.lastOpened || a.addedAt)));
  bookGrid.replaceChildren();
  if (!books.length) {
    const empty = document.createElement("div");
    empty.className = "empty-library";
    const content = document.createElement("div");
    const mark = document.createElement("img");
    mark.src = `${import.meta.env.BASE_URL}icons/icon.svg`;
    mark.alt = "";
    const title = document.createElement("strong");
    title.textContent = "A quiet place where books grow.";
    const note = document.createElement("span");
    note.textContent = "Import a TXT, EPUB, or PDF to begin — or drop files anywhere here.";
    content.append(mark, title, note);
    empty.append(content);
    bookGrid.append(empty);
    return;
  }

  for (const book of books) {
    const card = document.createElement("article");
    card.className = "book-card";
    const title = document.createElement("h2");
    title.textContent = book.title;
    const meta = document.createElement("div");
    meta.className = "book-meta";
    const opened = book.lastOpened ? new Date(book.lastOpened).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "Not opened yet";
    meta.textContent = `${book.format.toUpperCase()} · ${opened}`;
    const cloud = document.createElement("span");
    cloud.className = "book-status";
    cloud.textContent = statusFor(book);
    const track = document.createElement("div");
    track.className = "progress-track";
    const fill = document.createElement("span");
    fill.style.width = formatProgress(book.progress);
    track.append(fill);
    const progress = document.createElement("div");
    progress.className = "book-progress";
    progress.textContent = `${formatProgress(book.progress)} read`;
    const actions = document.createElement("div");
    actions.className = "book-actions";
    actions.append(button(book.progress ? "Resume" : "Open", "", () => openBook(book.id)));
    if (!book.driveFileId && driveState.connected) {
      actions.append(button("Upload", "", () => uploadBook(book.id)));
    }
    if (book.driveFileId) {
      if (book.hasLocalFile) actions.append(button("Remove download", "", () => removeLocalBook(book.id)));
      actions.append(button("Delete", "remove-button", () => deleteDriveBook(book.id)));
    } else {
      actions.append(button("Remove", "remove-button", () => removeLocalBook(book.id)));
    }
    card.append(title, meta, cloud, track, progress, actions);
    bookGrid.append(card);
  }
}

function extensionOf(file) {
  return file.name.split(".").pop()?.toLowerCase();
}

async function hashFile(file) {
  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  return `${file.size}:${file.name}`;
}

async function importFiles(files) {
  const existingBooks = await listBooks();
  let imported = 0;
  for (const file of files) {
    const format = extensionOf(file);
    if (!["txt", "epub", "pdf"].includes(format)) {
      showToast(`Skipped “${file.name}”: use TXT, EPUB, or PDF.`);
      continue;
    }
    const fileHash = await hashFile(file);
    const duplicate = existingBooks.find(
      (candidate) => (candidate.fileHash && candidate.fileHash === fileHash)
        || (candidate.fileName === file.name && candidate.fileSize === file.size),
    );
    if (duplicate) {
      const importCopy = await confirmDialog({
        title: "Book already in library",
        message: `“${file.name}” matches “${duplicate.title}” already in Moushroom. Import another copy anyway?`,
        confirmLabel: "Import copy",
      });
      if (!importCopy) continue;
    }
    const newBook = {
      id: crypto.randomUUID(),
      title: file.name.replace(/\.[^.]+$/, "") || file.name,
      fileName: file.name,
      format,
      mimeType: file.type,
      fileSize: file.size,
      fileHash,
      hasLocalFile: true,
      source: "local",
      driveFileId: null,
      position: format === "pdf" ? { page: 1 } : null,
      progress: 0,
      positionUpdatedAt: now(),
      addedAt: now(),
      lastOpened: null,
    };
    await saveBook(newBook, file);
    existingBooks.push(newBook);
    imported += 1;
  }
  fileInput.value = "";
  await renderLibrary();
  if (imported) showToast(`${imported} book${imported === 1 ? "" : "s"} added to Moushroom.`);
}

async function removeLocalBook(id) {
  const book = await getBook(id);
  if (!book) return;
  if (book.driveFileId && !book.hasLocalFile) return showToast("This book has no downloaded copy to remove.");
  const confirmed = await confirmDialog({
    title: book.driveFileId ? "Remove downloaded copy" : "Remove book",
    message: book.driveFileId
      ? `Remove the downloaded copy of “${book.title}” from this device? You can download it again while connected.`
      : `Remove “${book.title}” and its saved local position?`,
    confirmLabel: book.driveFileId ? "Remove download" : "Remove",
    danger: !book.driveFileId,
  });
  if (!confirmed) return;
  if (book.driveFileId) {
    await removeBookFile(book.id);
  } else {
    await Promise.all((await listAnnotations(book.id)).map((annotation) => deleteAnnotation(annotation.id)));
    await deleteBook(book.id);
  }
  await renderLibrary();
}

async function deleteDriveBook(id) {
  const book = await getBook(id);
  if (!book) return;
  const confirmed = await confirmDialog({
    title: "Delete from Drive and Moushroom",
    message: `Move “${book.title}” to Google Drive Trash and remove it from Moushroom on every device?`,
    confirmLabel: "Move to Trash",
    danger: true,
  });
  if (!confirmed) return;
  try {
    await drive.trashBook(id);
    showToast("Book moved to Google Drive Trash.");
  } catch (error) {
    showToast(error.message);
  }
}

async function uploadBook(id) {
  try {
    await drive.uploadBook(id);
    showToast("Book stored in Moushroom Books.");
    await renderLibrary();
  } catch (error) {
    showToast(error.message);
  }
}

async function cleanupReader({ flush = true } = {}) {
  if (flush) await flushPosition();
  clearTimeout(readerChromeTimer);
  txtReader.cleanup();
  epubReader.cleanup();
  await pdfReader.cleanup();
  readerContents.hidden = true;
  readerLocation.hidden = true;
  readerLocationText.textContent = "";
  contentsList.replaceChildren();
  closeModal(contentsDialog);
  readerAnnotations.hidden = true;
  annotations.reset();
}

function showReaderSurface(format) {
  textReaderEl.hidden = format !== "txt";
  epubReaderEl.hidden = format !== "epub";
  pdfReaderEl.hidden = format !== "pdf";
  pdfControls.hidden = format !== "pdf";
  readerLocation.hidden = true;
}

async function openBook(id) {
  try {
    await cleanupReader();
    currentBook = undefined;
    let book = await getBook(id);
    if (!book) throw new Error("This book is no longer in the library.");
    let fileBlob = await getBookFile(id);
    if (!fileBlob) {
      if (!book.driveFileId || !drive.connected) throw new Error("This book is not cached. Connect Google Drive to download it.");
      const downloaded = await drive.downloadBook(id);
      book = downloaded.book;
      fileBlob = downloaded.file;
    }
    currentBook = { ...book, lastOpened: now() };
    await saveBook(currentBook);
    const loadedAnnotations = await annotations.loadForBook(currentBook.id);
    readerTitle.textContent = currentBook.title;
    updateReaderProgress(currentBook.progress);
    showReaderSurface(currentBook.format);
    readerAnnotations.hidden = !["txt", "epub"].includes(currentBook.format);
    showView(readerView);
    if (currentBook.format === "txt") {
      const { hasContents, unavailableIds } = await txtReader.open(currentBook, fileBlob, {
        settings,
        annotations: loadedAnnotations,
      });
      annotations.setUnavailableIds(unavailableIds);
      readerContents.hidden = !hasContents;
    } else if (currentBook.format === "epub") {
      const { hasContents } = await epubReader.open(currentBook, fileBlob, {
        settings,
        annotations: loadedAnnotations,
        unavailableIds: annotations.unavailableIds,
      });
      readerContents.hidden = !hasContents;
    } else {
      await pdfReader.open(currentBook, fileBlob, settings);
      readerContents.hidden = !pdfReader.hasContents();
    }
    showReaderChrome();
  } catch (error) {
    showToast(error.message);
    if (!currentBook) showView(libraryView);
  }
}

function focusReader() {
  requestAnimationFrame(() => {
    if (currentBook?.format === "txt") txtReader.focus();
    else if (currentBook?.format === "epub") epubReader.focus();
  });
}

async function openContents() {
  if (annotationsDialog.open && !(await annotations.close())) return;
  closeModal(settingsDialog);
  const runSelect = (action) => {
    closeModal(contentsDialog);
    Promise.resolve(action()).catch((error) => showToast(error.message));
  };
  if (currentBook?.format === "txt") {
    txtReader.renderContents(contentsList, button, runSelect);
  } else if (currentBook?.format === "epub") {
    epubReader.renderContents(contentsList, button, runSelect);
  } else if (currentBook?.format === "pdf") {
    pdfReader.renderContents(contentsList, button, runSelect, settings);
  }
  showReaderChrome({ autoHide: false });
  openModal(contentsDialog);
  requestAnimationFrame(() => contentsList.querySelector('[aria-current="location"]')?.scrollIntoView({ block: "center" }));
}

async function navigateReader(direction) {
  if (!currentBook) return;
  if (annotations.selectionDraft) {
    annotations.clearSelectionDraft();
    if (annotations.mode) annotations.showSelectionActions();
  }
  if (currentBook.format === "txt") await txtReader.navigate(direction);
  else if (currentBook.format === "epub") await epubReader.navigate(direction);
  else if (pdfReader.isActive) await pdfReader.navigate(direction, settings);
}

function handleReaderKey(event) {
  if (event.key === "Escape" && annotations.mode) {
    event.preventDefault();
    return annotations.cancelAnnotationMode();
  }
  if (event.key === "Escape" && annotations.selectionDraft) {
    event.preventDefault();
    return annotations.clearSelectionDraft();
  }
  if (!readerView.classList.contains("active") || settingsDialog.open || contentsDialog.open || annotationsDialog.open) return;
  if (event.key === "Tab") showReaderChrome();
  if (event.shiftKey) return;
  if (/INPUT|SELECT|TEXTAREA/.test(event.target?.tagName)) return;
  if (["ArrowLeft", "PageUp"].includes(event.key)) {
    event.preventDefault();
    navigateReader(-1);
  } else if (["ArrowRight", "PageDown", " "].includes(event.key)) {
    event.preventDefault();
    navigateReader(1);
  } else if (event.key === "Escape") {
    returnToLibrary();
  }
}

function handleSwipe(start, end) {
  if (!start || !end) return false;
  const dx = end.clientX - start.clientX;
  const dy = end.clientY - start.clientY;
  if (Math.abs(dx) <= 60 || Math.abs(dx) <= Math.abs(dy) * 1.3) return false;
  ignoreReaderTap = true;
  setTimeout(() => { ignoreReaderTap = false; }, 400);
  navigateReader(dx < 0 ? 1 : -1);
  return true;
}

async function returnToLibrary({ flush = true } = {}) {
  if (annotationsDialog.open && !(await annotations.close())) return;
  annotations.cancelAnnotationMode({ reopen: false });
  clearTimeout(readerChromeTimer);
  if (flush) await flushPosition();
  currentBook = undefined;
  showView(libraryView);
  await cleanupReader({ flush: false });
  await renderLibrary();
}

async function enterLibrary() {
  showView(libraryView);
  await setPreference("welcome-seen-v1", true);
}

async function openSettings() {
  if (annotationsDialog.open && !(await annotations.close())) return;
  document.querySelector("#pdf-appearance-note").hidden = currentBook?.format !== "pdf";
  closeModal(contentsDialog);
  showReaderChrome({ autoHide: false });
  openModal(settingsDialog);
  populateSettingsForm();
  renderPresets();
}

function closeSettings() {
  closeModal(settingsDialog);
  if (epubReader.isActive) epubReader.resize();
}

const settingInputs = {
  txtMode: document.querySelector("#setting-txt-mode"),
  fontFamily: document.querySelector("#setting-font-family"),
  fontSize: document.querySelector("#setting-font-size"),
  textColor: document.querySelector("#setting-text-color"),
  backgroundColor: document.querySelector("#setting-background-color"),
  lineHeight: document.querySelector("#setting-line-height"),
  paragraphSpacing: document.querySelector("#setting-paragraph-spacing"),
  columnWidth: document.querySelector("#setting-column-width"),
  margins: document.querySelector("#setting-margins"),
};

function populateSettingsForm() {
  for (const [key, input] of Object.entries(settingInputs)) input.value = settings[key];
  document.querySelector("#font-size-output").textContent = `${settings.fontSize}px`;
  document.querySelector("#line-height-output").textContent = settings.lineHeight;
  document.querySelector("#paragraph-spacing-output").textContent = `${settings.paragraphSpacing}em`;
  document.querySelector("#column-width-output").textContent = `${settings.columnWidth}px`;
  document.querySelector("#margin-output").textContent = `${settings.margins}px`;
  for (const themeButton of document.querySelectorAll("[data-theme-choice]")) {
    themeButton.setAttribute("aria-pressed", String(themeButton.dataset.themeChoice === settings.theme));
  }
}

async function renderPresets() {
  const list = document.querySelector("#preset-list");
  const presets = (await listPresets()).filter((preset) => !preset.deleted).sort((a, b) => a.name.localeCompare(b.name));
  list.replaceChildren();
  if (!presets.length) {
    const empty = document.createElement("p");
    empty.className = "status-line";
    empty.textContent = "No saved presets yet.";
    list.append(empty);
    return;
  }
  for (const preset of presets) {
    const row = document.createElement("div");
    row.className = "preset-row";
    const name = document.createElement("strong");
    name.textContent = preset.name;
    row.append(
      name,
      button("Apply", "", () => applyPreset(preset)),
      button("Rename", "", () => renamePreset(preset)),
      button("Delete", "remove-button", () => deletePreset(preset)),
    );
    list.append(row);
  }
}

function presetValues() {
  const { updatedAt, ...values } = settings;
  return values;
}

async function storeCurrentPreset() {
  const input = document.querySelector("#preset-name");
  const name = input.value.trim();
  if (!name) return showToast("Give the preset a name first.");
  await savePreset({ id: crypto.randomUUID(), name, values: presetValues(), updatedAt: now(), deleted: false });
  input.value = "";
  await renderPresets();
  drive.syncSoon();
}

function applyPreset(preset) {
  settings = migrateSettings({ ...settings, ...preset.values, updatedAt: now() });
  applySettings({ refreshForm: true });
  scheduleSettingsSave();
  showToast(`Applied “${preset.name}”.`);
}

async function renamePreset(preset) {
  const result = await promptDialog({
    title: "Rename preset",
    initialValue: preset.name,
    placeholder: "Preset name",
    confirmLabel: "Rename",
  });
  const name = result?.trim();
  if (!name || name === preset.name) return;
  await savePreset({ ...preset, name, updatedAt: now() });
  await renderPresets();
  drive.syncSoon();
}

async function deletePreset(preset) {
  const confirmed = await confirmDialog({
    title: "Delete preset",
    message: `Delete the “${preset.name}” preset?`,
    confirmLabel: "Delete",
    danger: true,
  });
  if (!confirmed) return;
  await savePreset({ ...preset, deleted: true, updatedAt: now() });
  await renderPresets();
  drive.syncSoon();
}

async function disconnectDrive() {
  const confirmed = await confirmDialog({
    title: "Disconnect Google Drive",
    message: "Disconnect Google Drive from this browser? Local and cached books remain on this device.",
    confirmLabel: "Disconnect",
  });
  if (!confirmed) return;
  await drive.disconnect();
}

fileInput.addEventListener("change", () => importFiles(fileInput.files).catch((error) => showToast(error.message)));
document.querySelector("#welcome-enter").addEventListener("click", () => enterLibrary().catch((error) => showToast(error.message)));
document.querySelector("#brand-home").addEventListener("click", () => showView(welcomeView));
document.querySelector("#library-settings").addEventListener("click", () => openSettings().catch((error) => showToast(error.message)));
document.querySelector("#reader-settings").addEventListener("click", () => openSettings().catch((error) => showToast(error.message)));
document.querySelector("#settings-back").addEventListener("click", closeSettings);
document.querySelector("#reader-back").addEventListener("click", () => returnToLibrary().catch((error) => showToast(error.message)));
readerContents.addEventListener("click", () => openContents().catch((error) => showToast(error.message)));
readerAnnotations.addEventListener("click", () => annotations.open().catch((error) => showToast(error.message)));
readerLocation.addEventListener("click", () => openContents().catch((error) => showToast(error.message)));
readerLocation.addEventListener("pointerup", () => readerLocation.blur());
document.querySelector("#contents-close").addEventListener("click", () => closeModal(contentsDialog));
document.querySelector("#annotations-close").addEventListener("click", () => annotations.close().catch((error) => showToast(error.message)));
selectionHighlight.addEventListener("click", () => annotations.saveSelectionAs("highlight").catch((error) => showToast(error.message)));
selectionUnderline.addEventListener("click", () => annotations.saveSelectionAs("underline").catch((error) => showToast(error.message)));
selectionReanchorApply.addEventListener("click", () => annotations.saveSelectionAs().catch((error) => showToast(error.message)));
document.querySelector("#selection-cancel").addEventListener("click", () => (
  annotations.mode ? annotations.cancelAnnotationMode() : annotations.clearSelectionDraft()
));
document.querySelector("#reader-prev").addEventListener("click", () => navigateReader(-1));
document.querySelector("#reader-next").addEventListener("click", () => navigateReader(1));
driveButton.addEventListener("click", () => (drive.connected ? drive.sync() : drive.connect()).catch((error) => showToast(error.message)));
driveDisconnect.addEventListener("click", () => disconnectDrive().catch((error) => showToast(error.message)));
document.addEventListener("keydown", handleReaderKey);

contentsDialog.addEventListener("close", () => showReaderChrome());
settingsDialog.addEventListener("close", () => {
  if (epubReader.isActive) epubReader.resize();
  showReaderChrome();
});
annotationsDialog.addEventListener("close", () => showReaderChrome());
settingsDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeSettings();
});
annotationsDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  annotations.close().catch((error) => showToast(error.message));
});
bindBackdropClose(settingsDialog, closeSettings);
bindBackdropClose(contentsDialog, () => closeModal(contentsDialog));
bindBackdropClose(annotationsDialog, () => annotations.close().catch((error) => showToast(error.message)));

readerChrome.addEventListener("pointerenter", () => clearTimeout(readerChromeTimer));
readerChrome.addEventListener("pointerleave", () => showReaderChrome());
readerChrome.addEventListener("pointerup", (event) => {
  event.target.closest("button")?.blur();
  showReaderChrome();
});
readerStage.addEventListener("pointermove", revealChromeForMouse);
readerStage.addEventListener("click", toggleReaderChrome);
readerStage.addEventListener("pointerdown", (event) => {
  if (annotations.selectionDraft && !annotations.mode && !event.target.closest?.(".reader-annotation")) {
    annotations.clearSelectionDraft();
  }
});

const captureTxt = () => {
  if (currentBook?.format !== "txt") return;
  txtReader.captureSelection({
    suspended: annotationsDialog.open || settingsDialog.open || contentsDialog.open,
    annotationMode: annotations.mode,
    currentDraft: () => annotations.selectionDraft,
  });
};
textReaderEl.addEventListener("pointerup", () => setTimeout(captureTxt));
textReaderEl.addEventListener("keyup", () => setTimeout(captureTxt));
textReaderEl.addEventListener("click", (event) => {
  const annotation = event.target.closest?.(".reader-annotation");
  if (!annotation) return;
  event.stopPropagation();
  annotations.open(annotation.dataset.annotationId).catch((error) => showToast(error.message));
});
document.addEventListener("selectionchange", () => {
  if (currentBook?.format === "txt" && readerView.classList.contains("active")) requestAnimationFrame(captureTxt);
});

let stageTouch;
readerStage.addEventListener("touchstart", (event) => { stageTouch = event.changedTouches[0]; }, { passive: true });
readerStage.addEventListener("touchend", (event) => handleSwipe(stageTouch, event.changedTouches[0]), { passive: true });

let dragDepth = 0;
window.addEventListener("dragenter", (event) => {
  if (!event.dataTransfer?.types?.includes("Files")) return;
  dragDepth += 1;
  document.body.classList.add("drag-active");
});
window.addEventListener("dragover", (event) => {
  if (!event.dataTransfer?.types?.includes("Files")) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
});
window.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) document.body.classList.remove("drag-active");
});
window.addEventListener("drop", (event) => {
  if (!event.dataTransfer?.files?.length) return;
  event.preventDefault();
  dragDepth = 0;
  document.body.classList.remove("drag-active");
  if (welcomeView.classList.contains("active")) enterLibrary().catch(() => {});
  importFiles(event.dataTransfer.files).catch((error) => showToast(error.message));
});

for (const themeButton of document.querySelectorAll("[data-theme-choice]")) {
  themeButton.addEventListener("click", () => {
    const theme = themeButton.dataset.themeChoice;
    settings = { ...settings, theme, ...THEME_COLORS[theme], updatedAt: now() };
    delete settings.chrome;
    applySettings({ refreshForm: true });
    scheduleSettingsSave();
  });
}

for (const [key, input] of Object.entries(settingInputs)) {
  input.addEventListener("input", () => {
    const numeric = input.type === "range";
    updateSetting(key, numeric ? Number(input.value) : input.value);
    populateSettingsForm();
  });
}

document.querySelector("#restore-defaults").addEventListener("click", () => {
  settings = { ...DEFAULTS, updatedAt: now() };
  applySettings({ refreshForm: true });
  scheduleSettingsSave();
});
document.querySelector("#save-preset").addEventListener("click", () => storeCurrentPreset().catch((error) => showToast(error.message)));
document.querySelector("#settings-form").addEventListener("submit", (event) => event.preventDefault());

document.querySelector("#pdf-page").addEventListener("change", (event) => {
  const page = Math.min(pdfReader.numPages, Math.max(1, Number(event.target.value) || 1));
  pdfReader.renderPage(page, settings).catch((error) => showToast(error.message));
});
document.querySelector("#pdf-zoom-out").addEventListener("click", () => {
  updateSetting("pdfZoom", Math.max(0.6, Math.round((settings.pdfZoom - 0.1) * 10) / 10));
  pdfReader.updateZoomLabel(settings);
  pdfReader.renderPage(pdfReader.currentPage, settings).catch((error) => showToast(error.message));
});
document.querySelector("#pdf-zoom-in").addEventListener("click", () => {
  updateSetting("pdfZoom", Math.min(2.5, Math.round((settings.pdfZoom + 0.1) * 10) / 10));
  pdfReader.updateZoomLabel(settings);
  pdfReader.renderPage(pdfReader.currentPage, settings).catch((error) => showToast(error.message));
});
document.querySelector("#pdf-brightness").addEventListener("input", (event) => updateSetting("pdfBrightness", Number(event.target.value)));
document.querySelector("#pdf-night").addEventListener("change", (event) => updateSetting("pdfNight", event.target.checked));

window.addEventListener("pagehide", () => {
  flushPosition().catch(() => {});
  flushSettingsSave();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    flushPosition().catch(() => {});
    flushSettingsSave();
  }
});
window.addEventListener("resize", () => {
  if (currentBook?.format === "txt" && txtReader.hasSource) {
    txtReader.scheduleLayout(txtReader.getOffset(), settings, annotations.list, annotations.unavailableIds);
  }
  if (epubReader.isActive) epubReader.resize();
  if (pdfReader.isActive && currentBook?.format === "pdf") pdfReader.handleResize(settings);
});

let versionRecoveryStarted = false;
function handleDatabaseVersionError() {
  if (versionRecoveryStarted) return;
  versionRecoveryStarted = true;
  recoverFromVersionError().then((reloading) => {
    if (!reloading) {
      showToast("A newer version of Moushroom is needed to open your library. Connect to the internet and reload.");
    }
  });
}

setVersionErrorHandler(() => {
  handleDatabaseVersionError();
});

async function start() {
  const [storedSettings, welcomeSeen] = await Promise.all([getPreference("reader-settings"), getPreference("welcome-seen-v1")]);
  settings = migrateSettings(storedSettings);
  if (!settings.updatedAt || (storedSettings && storedSettings.fontFamily !== settings.fontFamily)) {
    settings.updatedAt = settings.updatedAt || now();
    await setPreference("reader-settings", settings);
  }
  applySettings();
  await renderLibrary();
  showView(welcomeSeen ? libraryView : welcomeView);
  await drive.initialize();
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  registerServiceWorker({
    serviceWorker: navigator.serviceWorker,
    baseUrl: import.meta.env.BASE_URL,
    reload: () => window.location.reload(),
    windowTarget: window,
    documentTarget: document,
  });
}
start().catch((error) => {
  if (isDatabaseVersionError(error)) {
    handleDatabaseVersionError();
    return;
  }
  showToast(`Moushroom could not start: ${error.message}`);
});
