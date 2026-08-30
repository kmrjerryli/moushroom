import "./styles.css";
import ePub from "epubjs";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { createDriveSync } from "./drive.js";
import { deleteBook, getBook, getPreference, listBooks, listPresets, saveBook, savePreset, setPreference } from "./db.js";
import { decodeTxt } from "./txt-decode.js";
import { findTxtHeadingContext, parseTxtSections } from "./txt-headings.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

const THEME_COLORS = {
  light: { textColor: "#2f332f", backgroundColor: "#f7f3e9", chrome: "#f2efe7" },
  dark: { textColor: "#eee6d4", backgroundColor: "#17211d", chrome: "#17211d" },
  sepia: { textColor: "#443b2f", backgroundColor: "#eee2c8", chrome: "#e8ddc5" },
};

const DEFAULTS = {
  theme: "dark",
  fontFamily: "Georgia, 'Times New Roman', serif",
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

const TXT_PAGE_TURN_MS = 160;
const READER_CHROME_HIDE_MS = 2400;

const views = [...document.querySelectorAll(".view")];
const welcomeView = document.querySelector("#welcome-view");
const libraryView = document.querySelector("#library-view");
const readerView = document.querySelector("#reader-view");
const settingsDialog = document.querySelector("#settings-dialog");
const bookGrid = document.querySelector("#book-grid");
const fileInput = document.querySelector("#file-input");
const driveButton = document.querySelector("#drive-button");
const driveStatus = document.querySelector("#drive-status");
const readerTitle = document.querySelector("#reader-title");
const readerProgress = document.querySelector("#reader-progress");
const readerContents = document.querySelector("#reader-contents");
const readerChrome = document.querySelector("#reader-chrome");
const readerStage = document.querySelector("#reader-stage");
const readerLocation = document.querySelector("#reader-location");
const readerLocationText = document.querySelector("#reader-location-text");
const readerFooterProgress = document.querySelector("#reader-footer-progress");
const textReader = document.querySelector("#text-reader");
const textContent = document.querySelector("#text-content");
const epubReader = document.querySelector("#epub-reader");
const pdfReader = document.querySelector("#pdf-reader");
const pdfControls = document.querySelector("#pdf-controls");
const pdfCanvas = document.querySelector("#pdf-canvas");
const pdfPageWrap = document.querySelector("#pdf-page-wrap");
const contentsDialog = document.querySelector("#contents-dialog");
const contentsList = document.querySelector("#contents-list");
const toastElement = document.querySelector("#toast");
const skipLink = document.querySelector(".skip-link");

let settings;
let saveSettingsTimer;
let toastTimer;
let currentBook;
let pendingPosition;
let positionTimer;
let epubPublication;
let epubRendition;
let pdfDocument;
let pdfRenderTask;
let pdfRenderSequence = 0;
let textHeadings = [];
let textSource = "";
let textSections = [];
let currentTextSectionIndex = 0;
let textSectionIndex = 0;
let textPageIndex = 0;
let textPageCount = 1;
let textRenderMode;
let textNodeLocations = [];
let textNodeMap = new WeakMap();
let textLayoutFrame;
let textScrollFrame;
let textPageAnimation;
let readerChromeTimer;
let ignoreReaderTap = false;
let lastChromePointerMove = 0;
let driveState = { connected: false, configured: false };

function now() {
  return new Date().toISOString();
}

function showToast(message) {
  clearTimeout(toastTimer);
  toastElement.textContent = message;
  toastElement.classList.add("visible");
  toastTimer = setTimeout(() => toastElement.classList.remove("visible"), 3600);
}

function showView(view) {
  for (const candidate of views) candidate.classList.toggle("active", candidate === view);
  document.title = view === readerView && currentBook ? `${currentBook.title} · Moushroom` : "Moushroom · 书菌";
  skipLink.href = view === welcomeView ? "#welcome-main" : view === libraryView ? "#library-main-content" : "#reader-stage";
}

function formatProgress(value) {
  return `${Math.round(Math.max(0, Math.min(1, value || 0)) * 100)}%`;
}

function applySettings({ refreshForm = false } = {}) {
  const textOffset = currentBook?.format === "txt" && textSource ? currentTxtOffset() : null;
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
  epubReader.style.maxWidth = `${settings.columnWidth + settings.margins * 2}px`;
  document.querySelector('meta[name="theme-color"]').content = THEME_COLORS[settings.theme]?.chrome || settings.backgroundColor;
  applyPdfFilters();
  applyEpubTheme();
  if (epubRendition) requestAnimationFrame(() => epubRendition?.resize());
  if (textOffset !== null) scheduleTextLayout(textOffset);
  if (refreshForm) populateSettingsForm();
}

function applyEpubTheme() {
  if (!epubRendition) return;
  epubRendition.themes.default({
    body: {
      color: `${settings.textColor} !important`,
      background: `${settings.backgroundColor} !important`,
      "font-family": `${settings.fontFamily} !important`,
      "font-size": `${settings.fontSize}px !important`,
      "line-height": `${settings.lineHeight} !important`,
      padding: `0 ${Math.min(settings.margins, 50)}px !important`,
    },
    p: { "margin-bottom": `${settings.paragraphSpacing}em !important` },
    a: { color: "inherit !important" },
  });
}

function applyPdfFilters() {
  if (!settings) return;
  const filters = [`brightness(${settings.pdfBrightness}%)`];
  if (settings.pdfNight) filters.push("invert(1) hue-rotate(180deg)");
  pdfPageWrap.style.filter = filters.join(" ");
  document.querySelector("#pdf-night-warning").hidden = !settings.pdfNight;
}

function scheduleSettingsSave() {
  clearTimeout(saveSettingsTimer);
  saveSettingsTimer = setTimeout(() => {
    setPreference("reader-settings", settings).then(() => drive.syncSoon()).catch((error) => showToast(error.message));
  }, 250);
}

function updateSetting(key, value) {
  settings = { ...settings, [key]: value, updatedAt: now() };
  applySettings();
  scheduleSettingsSave();
}

function statusFor(book) {
  if (!book.driveFileId) return "Local only";
  return book.file ? "Stored in Google Drive · cached" : "Stored in Google Drive · not cached";
}

function button(label, className, action) {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = label;
  if (className) element.className = className;
  element.addEventListener("click", action);
  return element;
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
    note.textContent = "Import a TXT, EPUB, or PDF to begin.";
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
      if (book.file) actions.append(button("Remove download", "", () => removeLocalBook(book.id)));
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

async function importFiles(files) {
  let imported = 0;
  for (const file of files) {
    const format = extensionOf(file);
    if (!["txt", "epub", "pdf"].includes(format)) {
      showToast(`Skipped “${file.name}”: use TXT, EPUB, or PDF.`);
      continue;
    }
    await saveBook({
      id: crypto.randomUUID(),
      title: file.name.replace(/\.[^.]+$/, "") || file.name,
      fileName: file.name,
      format,
      mimeType: file.type,
      file,
      source: "local",
      driveFileId: null,
      position: format === "pdf" ? { page: 1 } : null,
      progress: 0,
      positionUpdatedAt: now(),
      addedAt: now(),
      lastOpened: null,
    });
    imported += 1;
  }
  fileInput.value = "";
  await renderLibrary();
  if (imported) showToast(`${imported} book${imported === 1 ? "" : "s"} added to Moushroom.`);
}

async function removeLocalBook(id) {
  const book = await getBook(id);
  if (!book) return;
  if (book.driveFileId && !book.file) return showToast("This book has no downloaded copy to remove.");
  const message = book.driveFileId
    ? `Remove the downloaded copy of “${book.title}” from this device? You can download it again while connected.`
    : `Remove “${book.title}” and its saved local position?`;
  if (!confirm(message)) return;
  if (book.driveFileId) await saveBook({ ...book, file: null });
  else await deleteBook(book.id);
  await renderLibrary();
}

async function deleteDriveBook(id) {
  const book = await getBook(id);
  if (!book) return;
  if (!confirm(`Move “${book.title}” to Google Drive Trash and remove it from Moushroom on every device?`)) return;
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

function updateReaderProgress(progress, detail) {
  const label = detail || formatProgress(progress);
  readerProgress.textContent = label;
  readerFooterProgress.textContent = label;
}

function hideReaderChrome() {
  clearTimeout(readerChromeTimer);
  if (!readerView.classList.contains("active") || settingsDialog.open || contentsDialog.open || readerChrome.contains(document.activeElement)) return;
  readerChrome.classList.add("reader-chrome-hidden");
  readerChrome.setAttribute("aria-hidden", "true");
}

function showReaderChrome({ autoHide = true } = {}) {
  clearTimeout(readerChromeTimer);
  readerChrome.classList.remove("reader-chrome-hidden");
  readerChrome.removeAttribute("aria-hidden");
  if (autoHide && currentBook && readerView.classList.contains("active") && !settingsDialog.open && !contentsDialog.open) {
    readerChromeTimer = setTimeout(hideReaderChrome, READER_CHROME_HIDE_MS);
  }
}

function toggleReaderChrome() {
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

async function cleanupReader() {
  await flushPosition();
  clearTimeout(readerChromeTimer);
  textReader.removeEventListener("scroll", onTextScroll);
  cancelAnimationFrame(textLayoutFrame);
  cancelAnimationFrame(textScrollFrame);
  cancelAnimationFrame(textPageAnimation);
  if (epubRendition) epubRendition.destroy();
  if (epubPublication) epubPublication.destroy();
  if (pdfRenderTask) pdfRenderTask.cancel();
  if (pdfDocument) await pdfDocument.destroy();
  epubRendition = undefined;
  epubPublication = undefined;
  pdfRenderTask = undefined;
  pdfDocument = undefined;
  pdfRenderSequence += 1;
  textContent.replaceChildren();
  epubReader.replaceChildren();
  readerContents.hidden = true;
  readerLocation.hidden = true;
  readerLocationText.textContent = "";
  textHeadings = [];
  textSource = "";
  textSections = [];
  currentTextSectionIndex = 0;
  textNodeLocations = [];
  textNodeMap = new WeakMap();
  textRenderMode = undefined;
  textReader.classList.remove("paged");
  textContent.style.removeProperty("--txt-page-inset");
  textContent.style.removeProperty("--txt-page-column");
  contentsList.replaceChildren();
  if (contentsDialog.open) contentsDialog.close();
}

function showReaderSurface(format) {
  textReader.hidden = format !== "txt";
  epubReader.hidden = format !== "epub";
  pdfReader.hidden = format !== "pdf";
  pdfControls.hidden = format !== "pdf";
  readerLocation.hidden = format !== "txt" || !readerLocationText.textContent;
}

async function openBook(id) {
  try {
    await cleanupReader();
    currentBook = undefined;
    let book = await getBook(id);
    if (!book) throw new Error("This book is no longer in the library.");
    if (!book.file) {
      if (!book.driveFileId || !drive.connected) throw new Error("This book is not cached. Connect Google Drive to download it.");
      book = await drive.downloadBook(id);
    }
    currentBook = { ...book, lastOpened: now() };
    await saveBook(currentBook);
    readerTitle.textContent = currentBook.title;
    updateReaderProgress(currentBook.progress);
    showReaderSurface(currentBook.format);
    showView(readerView);
    if (currentBook.format === "txt") await openText();
    else if (currentBook.format === "epub") await openEpub();
    else await openPdf();
    showReaderChrome();
  } catch (error) {
    showToast(error.message);
    if (!currentBook) showView(libraryView);
  }
}

async function openText() {
  ({ text: textSource, sections: textSections } = parseTxtSections(decodeTxt(await currentBook.file.arrayBuffer())));
  textHeadings = textSections.flatMap((section, sectionIndex) => section.kind ? [{
    id: `txt-heading-${sectionIndex}`,
    kind: section.kind,
    title: section.title,
    offset: section.startOffset,
    sectionIndex,
  }] : []);
  readerContents.hidden = !textHeadings.length;
  const legacyProgress = currentBook.position?.scrollFraction;
  const savedOffset = Number.isFinite(currentBook.position?.offset)
    ? currentBook.position.offset
    : Math.round((Number.isFinite(legacyProgress) ? legacyProgress : currentBook.progress || 0) * textSource.length);
  await renderTextAt(savedOffset);
  if (!Number.isFinite(currentBook.position?.offset)) {
    queuePosition({ offset: savedOffset }, txtProgress(savedOffset));
    if (textRenderMode === "pages") setTxtPage(textPageIndex, { behavior: "auto", save: false, anchor: savedOffset });
  }
}

function estimateTxtLines(text) {
  // ponytail: approximate off-screen chapter height; replace with virtualization only if unusual TXT layouts still lag.
  const width = Math.max(260, Math.min(settings.columnWidth, textReader.clientWidth - settings.margins * 2 || settings.columnWidth));
  const charactersPerLine = Math.max(12, Math.floor(width / settings.fontSize));
  return text.split("\n").reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / charactersPerLine)), 0);
}

function txtProgress(offset) {
  return Math.max(0, Math.min(1, offset / Math.max(1, textSource.length)));
}

function txtSectionAt(offset) {
  let low = 0;
  let high = textSections.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (textSections[middle].startOffset <= offset) low = middle;
    else high = middle - 1;
  }
  return low;
}

function trackTxtNode(element, text, startOffset) {
  element.textContent = text;
  const node = element.firstChild;
  if (!node) return;
  const location = { node, start: startOffset, end: startOffset + text.length };
  textNodeLocations.push(location);
  textNodeMap.set(node, location);
}

function appendTxtSection(fragment, section, sectionIndex, scrolling) {
  if (section.kind) {
    const heading = document.createElement(section.kind === "volume" ? "h2" : "h3");
    heading.id = `txt-heading-${sectionIndex}`;
    heading.tabIndex = -1;
    trackTxtNode(heading, section.title, section.startOffset);
    fragment.append(heading);
  }
  for (const block of section.blocks) {
    const body = document.createElement("p");
    if (scrolling && block.text.length > 1000) {
      body.className = "txt-section-body";
      body.style.setProperty("--txt-intrinsic-size", `${estimateTxtLines(block.text) * settings.lineHeight}em`);
    }
    trackTxtNode(body, block.text, block.startOffset);
    fragment.append(body);
  }
}

function resetTxtLocations() {
  textNodeLocations = [];
  textNodeMap = new WeakMap();
}

function nextLayout() {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

async function renderTextAt(offset) {
  const safeOffset = Math.max(0, Math.min(textSource.length, Number(offset) || 0));
  if (settings.txtMode === "scroll") return renderScrolledText(safeOffset);
  return renderPagedText(txtSectionAt(safeOffset), safeOffset);
}

async function renderScrolledText(offset) {
  resetTxtLocations();
  textReader.removeEventListener("scroll", onTextScroll);
  textReader.classList.remove("paged");
  textRenderMode = "scroll";
  const fragment = document.createDocumentFragment();
  textSections.forEach((section, index) => appendTxtSection(fragment, section, index, true));
  textContent.replaceChildren(fragment);
  textReader.scrollTo({ top: 0, left: 0, behavior: "auto" });
  textReader.addEventListener("scroll", onTextScroll, { passive: true });
  await nextLayout();
  restoreScrolledTxtOffset(offset);
  textReader.focus({ preventScroll: true });
  updateReaderProgress(txtProgress(offset));
  updateTxtLocation(offset);
}

function setTxtPageDimensions() {
  const width = Math.max(1, textReader.clientWidth);
  const maximumInset = Math.max(12, (width - 260) / 2);
  const inset = Math.min(maximumInset, Math.max(settings.margins, (width - settings.columnWidth) / 2));
  textContent.style.setProperty("--txt-page-inset", `${inset}px`);
  textContent.style.setProperty("--txt-page-column", `${Math.max(1, width - inset * 2)}px`);
}

async function renderPagedText(sectionIndex, offset, { lastPage = false, save = false } = {}) {
  textSectionIndex = Math.max(0, Math.min(textSections.length - 1, sectionIndex));
  resetTxtLocations();
  textReader.removeEventListener("scroll", onTextScroll);
  textReader.classList.add("paged");
  textRenderMode = "pages";
  setTxtPageDimensions();
  const fragment = document.createDocumentFragment();
  appendTxtSection(fragment, textSections[textSectionIndex], textSectionIndex, false);
  textContent.replaceChildren(fragment);
  textReader.scrollTo({ top: 0, left: 0, behavior: "auto" });
  await nextLayout();
  textPageCount = Math.max(1, Math.ceil((textContent.scrollWidth - 1) / Math.max(1, textReader.clientWidth)));
  const page = lastPage ? textPageCount - 1 : txtPageForOffset(offset);
  setTxtPage(page, { behavior: "auto", save, anchor: lastPage ? undefined : offset });
  textReader.focus({ preventScroll: true });
}

function findTxtLocation(offset) {
  if (!textNodeLocations.length) return null;
  let low = 0;
  let high = textNodeLocations.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const location = textNodeLocations[middle];
    if (offset < location.start) high = middle - 1;
    else if (offset >= location.end) low = middle + 1;
    else return location;
  }
  return textNodeLocations[Math.min(low, textNodeLocations.length - 1)];
}

function txtRectAt(offset) {
  const location = findTxtLocation(offset);
  if (!location?.node.length) return null;
  const local = Math.max(0, Math.min(location.node.length - 1, offset - location.start));
  const range = document.createRange();
  range.setStart(location.node, local);
  range.setEnd(location.node, local + 1);
  return range.getClientRects()[0] || range.getBoundingClientRect();
}

function normalizeTxtOffset(offset) {
  const location = findTxtLocation(offset);
  if (!location) return 0;
  return Math.max(location.start, Math.min(location.end - 1, offset));
}

function txtPageForOffset(offset) {
  const rect = txtRectAt(offset);
  if (!rect) return 0;
  const readerRect = textReader.getBoundingClientRect();
  const absoluteLeft = rect.left - readerRect.left + textReader.scrollLeft;
  return Math.max(0, Math.min(textPageCount - 1, Math.floor(absoluteLeft / Math.max(1, textReader.clientWidth))));
}

function firstTxtOffsetOnPage(page) {
  const section = textSections[textSectionIndex];
  if (!page || !textNodeLocations.length) return section.startOffset;
  let low = section.startOffset;
  let high = Math.max(low, section.endOffset - 1);
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (txtPageForOffset(middle) < page) low = middle + 1;
    else high = middle;
  }
  return normalizeTxtOffset(low);
}

function scrollToTxtPage(left, behavior) {
  cancelAnimationFrame(textPageAnimation);
  if (behavior !== "smooth" || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    textReader.scrollTo({ top: 0, left, behavior: "auto" });
    return;
  }
  const start = textReader.scrollLeft;
  const distance = left - start;
  const startedAt = performance.now();
  const frame = (time) => {
    const elapsed = Math.min(1, (time - startedAt) / TXT_PAGE_TURN_MS);
    const eased = elapsed * elapsed * (3 - 2 * elapsed);
    textReader.scrollLeft = start + distance * eased;
    if (elapsed < 1) textPageAnimation = requestAnimationFrame(frame);
  };
  textPageAnimation = requestAnimationFrame(frame);
}

function setTxtPage(page, { behavior = "smooth", save = true, anchor } = {}) {
  textPageIndex = Math.max(0, Math.min(textPageCount - 1, page));
  scrollToTxtPage(textPageIndex * textReader.clientWidth, behavior);
  const offset = Number.isFinite(anchor) ? anchor : firstTxtOffsetOnPage(textPageIndex);
  const progress = txtProgress(offset);
  if (save) queuePosition({ offset }, progress);
  updateReaderProgress(progress, `Page ${textPageIndex + 1} of ${textPageCount} · ${formatProgress(progress)}`);
  updateTxtLocation(offset);
}

function updateTxtLocation(offset) {
  const { volume, chapter, sectionIndex } = findTxtHeadingContext(textSections, offset);
  const label = [volume?.title, chapter?.title].filter(Boolean).join(" · ");
  currentTextSectionIndex = sectionIndex;
  readerLocationText.textContent = label;
  readerLocation.hidden = !label;
  readerLocation.setAttribute("aria-label", label ? `Open Contents at ${label}` : "Open Contents");
}

function txtOffsetAtViewport() {
  const readerRect = textReader.getBoundingClientRect();
  const contentRect = textContent.getBoundingClientRect();
  const x = Math.min(readerRect.right - 8, Math.max(readerRect.left + 8, contentRect.left + 8));
  const step = Math.max(18, settings.fontSize * settings.lineHeight);
  for (let y = readerRect.top + 8; y < readerRect.bottom - 8; y += step) {
    const position = document.caretPositionFromPoint?.(x, y);
    const range = position ? null : document.caretRangeFromPoint?.(x, y);
    const node = position?.offsetNode || range?.startContainer;
    const local = position?.offset ?? range?.startOffset;
    const location = textNodeMap.get(node);
    if (location && Number.isFinite(local)) return Math.min(location.end, location.start + local);
  }
  return null;
}

function currentTxtOffset() {
  if (!textSource) return 0;
  if (textRenderMode === "pages") return firstTxtOffsetOnPage(textPageIndex);
  return txtOffsetAtViewport() ?? Math.round((textReader.scrollTop / Math.max(1, textReader.scrollHeight - textReader.clientHeight)) * textSource.length);
}

function restoreScrolledTxtOffset(offset) {
  const rect = txtRectAt(offset);
  if (!rect) return;
  const readerRect = textReader.getBoundingClientRect();
  textReader.scrollTop = Math.max(0, textReader.scrollTop + rect.top - readerRect.top - Math.min(40, readerRect.height * .08));
}

async function relayoutPagedText(offset) {
  setTxtPageDimensions();
  await nextLayout();
  textPageCount = Math.max(1, Math.ceil((textContent.scrollWidth - 1) / Math.max(1, textReader.clientWidth)));
  setTxtPage(txtPageForOffset(offset), { behavior: "auto", save: false, anchor: offset });
}

function scheduleTextLayout(offset) {
  cancelAnimationFrame(textLayoutFrame);
  textLayoutFrame = requestAnimationFrame(() => {
    textLayoutFrame = undefined;
    const work = textRenderMode !== settings.txtMode
      ? renderTextAt(offset)
      : textRenderMode === "pages"
        ? relayoutPagedText(offset)
        : nextLayout().then(() => restoreScrolledTxtOffset(offset));
    work.catch((error) => showToast(error.message));
  });
}

function renderTextContents(headings) {
  contentsList.replaceChildren();
  const beginning = button("Beginning of book", "toc-link toc-start", () => jumpToTextSection(0));
  if (!textSections[currentTextSectionIndex]?.kind) beginning.setAttribute("aria-current", "location");
  contentsList.append(beginning);
  const groups = [];
  let current = { volume: null, chapters: [] };
  for (const heading of headings) {
    if (heading.kind === "volume") {
      if (current.volume || current.chapters.length) groups.push(current);
      current = { volume: heading, chapters: [] };
    } else current.chapters.push(heading);
  }
  if (current.volume || current.chapters.length) groups.push(current);

  for (const section of groups) {
    const group = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = section.volume?.title || "Chapters";
    const chapters = document.createElement("div");
    chapters.className = "toc-chapters";
    const sectionIndexes = [section.volume, ...section.chapters].filter(Boolean).map((heading) => heading.sectionIndex);
    const isCurrentGroup = sectionIndexes.includes(currentTextSectionIndex);
    let populated = false;
    const populate = () => {
      if (populated) return;
      populated = true;
      if (section.volume) {
        const start = button("Start of volume", "toc-link toc-start", () => jumpToTextSection(section.volume.sectionIndex));
        start.setAttribute("aria-label", `Go to ${section.volume.title}`);
        if (section.volume.sectionIndex === currentTextSectionIndex) start.setAttribute("aria-current", "location");
        chapters.append(start);
      }
      for (const heading of section.chapters) {
        const link = button(heading.title, "toc-link", () => jumpToTextSection(heading.sectionIndex));
        if (heading.sectionIndex === currentTextSectionIndex) link.setAttribute("aria-current", "location");
        chapters.append(link);
      }
    };
    group.addEventListener("toggle", () => { if (group.open) populate(); });
    if (isCurrentGroup) {
      group.open = true;
      populate();
    }
    group.append(summary, chapters);
    contentsList.append(group);
  }
}

function openContents() {
  renderTextContents(textHeadings);
  if (settingsDialog.open) closeSettings();
  showReaderChrome({ autoHide: false });
  if (!contentsDialog.open) contentsDialog.show();
  requestAnimationFrame(() => contentsList.querySelector('[aria-current="location"]')?.scrollIntoView({ block: "center" }));
}

async function jumpToTextSection(sectionIndex) {
  contentsDialog.close();
  const offset = textSections[sectionIndex]?.startOffset || 0;
  if (textRenderMode === "pages") await renderPagedText(sectionIndex, offset, { save: true });
  else {
    restoreScrolledTxtOffset(offset);
    queuePosition({ offset }, txtProgress(offset));
    updateTxtLocation(offset);
  }
}

function onTextScroll() {
  if (textScrollFrame) return;
  textScrollFrame = requestAnimationFrame(() => {
    textScrollFrame = undefined;
    const offset = currentTxtOffset();
    queuePosition({ offset }, txtProgress(offset));
    updateTxtLocation(offset);
  });
}

async function openEpub() {
  epubPublication = ePub(await currentBook.file.arrayBuffer());
  epubRendition = epubPublication.renderTo(epubReader, {
    width: "100%",
    height: "100%",
    flow: "paginated",
    spread: "none",
    allowScriptedContent: false,
  });
  applyEpubTheme();
  epubRendition.on("relocated", (location) => {
    let progress = location.start?.percentage;
    if (!Number.isFinite(progress) && location.start?.cfi && epubPublication.locations.length()) {
      progress = epubPublication.locations.percentageFromCfi(location.start.cfi);
    }
    queuePosition({ cfi: location.start?.cfi }, Number.isFinite(progress) ? progress : currentBook.progress);
  });
  epubRendition.on("keyup", (event) => handleReaderKey(event));
  epubRendition.on("click", toggleReaderChrome);
  epubRendition.on("mousemove", revealChromeForMouse);
  let touchStart;
  epubRendition.on("touchstart", (event) => { touchStart = event.changedTouches?.[0]; });
  epubRendition.on("touchend", (event) => handleSwipe(touchStart, event.changedTouches?.[0]));
  await epubRendition.display(currentBook.position?.cfi || undefined);
  epubPublication.ready.then(() => epubPublication.locations.generate(1600)).then(() => {
    const cfi = epubRendition.currentLocation()?.start?.cfi;
    if (cfi) queuePosition({ cfi }, epubPublication.locations.percentageFromCfi(cfi));
  }).catch(() => {});
}

async function openPdf() {
  const data = new Uint8Array(await currentBook.file.arrayBuffer());
  pdfDocument = await pdfjsLib.getDocument({
    data,
    cMapUrl: `${import.meta.env.BASE_URL}pdfjs/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${import.meta.env.BASE_URL}pdfjs/standard_fonts/`,
  }).promise;
  const page = Math.min(Math.max(1, currentBook.position?.page || 1), pdfDocument.numPages);
  document.querySelector("#pdf-page").max = pdfDocument.numPages;
  document.querySelector("#pdf-page-count").textContent = `/ ${pdfDocument.numPages}`;
  document.querySelector("#pdf-brightness").value = settings.pdfBrightness;
  document.querySelector("#pdf-night").checked = settings.pdfNight;
  updatePdfZoomLabel();
  await renderPdfPage(page);
}

async function renderPdfPage(pageNumber) {
  if (!pdfDocument) return;
  const sequence = ++pdfRenderSequence;
  if (pdfRenderTask) pdfRenderTask.cancel();
  const page = await pdfDocument.getPage(pageNumber);
  if (sequence !== pdfRenderSequence) return;
  const base = page.getViewport({ scale: 1 });
  const available = Math.max(260, pdfReader.clientWidth - 32);
  const fitScale = Math.min(available / base.width, 1.5);
  const scale = fitScale * settings.pdfZoom;
  const viewport = page.getViewport({ scale });
  const pixelRatio = Math.min(devicePixelRatio || 1, 2);
  pdfCanvas.width = Math.floor(viewport.width * pixelRatio);
  pdfCanvas.height = Math.floor(viewport.height * pixelRatio);
  pdfCanvas.style.width = `${Math.floor(viewport.width)}px`;
  pdfCanvas.style.height = `${Math.floor(viewport.height)}px`;
  const context = pdfCanvas.getContext("2d", { alpha: false });
  pdfRenderTask = page.render({ canvasContext: context, viewport, transform: pixelRatio === 1 ? null : [pixelRatio, 0, 0, pixelRatio, 0, 0] });
  try {
    await pdfRenderTask.promise;
  } catch (error) {
    if (error?.name !== "RenderingCancelledException") throw error;
    return;
  }
  if (sequence !== pdfRenderSequence) return;
  document.querySelector("#pdf-page").value = pageNumber;
  pdfReader.scrollTo({ top: 0, left: 0 });
  const progress = pdfDocument.numPages > 1 ? (pageNumber - 1) / (pdfDocument.numPages - 1) : 1;
  queuePosition({ page: pageNumber }, progress);
  updateReaderProgress(progress, `Page ${pageNumber} of ${pdfDocument.numPages} · ${formatProgress(progress)}`);
}

function updatePdfZoomLabel() {
  document.querySelector("#pdf-zoom-label").textContent = `${Math.round(settings.pdfZoom * 100)}%`;
}

async function navigateTxtPages(direction) {
  if (direction > 0 && textPageIndex < textPageCount - 1) return setTxtPage(textPageIndex + 1);
  if (direction < 0 && textPageIndex > 0) return setTxtPage(textPageIndex - 1);
  const nextSection = textSectionIndex + direction;
  if (nextSection < 0 || nextSection >= textSections.length) return;
  await renderPagedText(nextSection, textSections[nextSection].startOffset, { lastPage: direction < 0, save: true });
}

async function navigateReader(direction) {
  if (!currentBook) return;
  if (currentBook.format === "txt") {
    if (textRenderMode === "pages") await navigateTxtPages(direction);
    else textReader.scrollBy({ top: direction * textReader.clientHeight * 0.82, behavior: "smooth" });
  } else if (currentBook.format === "epub") {
    await (direction > 0 ? epubRendition?.next() : epubRendition?.prev());
  } else if (pdfDocument) {
    const current = Number(document.querySelector("#pdf-page").value);
    await renderPdfPage(Math.min(pdfDocument.numPages, Math.max(1, current + direction)));
  }
}

function handleReaderKey(event) {
  if (event.key === "Escape" && settingsDialog.open) return closeSettings();
  if (event.key === "Escape" && contentsDialog.open) return contentsDialog.close();
  if (!readerView.classList.contains("active") || settingsDialog.open || contentsDialog.open) return;
  if (event.key === "Tab") showReaderChrome();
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

async function returnToLibrary() {
  clearTimeout(readerChromeTimer);
  await flushPosition();
  currentBook = undefined;
  showView(libraryView);
  await cleanupReader();
  await renderLibrary();
}

async function enterLibrary() {
  showView(libraryView);
  await setPreference("welcome-seen-v1", true);
}

function openSettings() {
  document.querySelector("#pdf-appearance-note").hidden = currentBook?.format !== "pdf";
  if (contentsDialog.open) contentsDialog.close();
  showReaderChrome({ autoHide: false });
  if (!settingsDialog.open) settingsDialog.show();
  populateSettingsForm();
  renderPresets();
}

function closeSettings() {
  if (settingsDialog.open) settingsDialog.close();
  if (epubRendition) epubRendition.resize();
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
  settings = { ...settings, ...preset.values, updatedAt: now() };
  applySettings({ refreshForm: true });
  scheduleSettingsSave();
  showToast(`Applied “${preset.name}”.`);
}

async function renamePreset(preset) {
  const name = prompt("Rename preset", preset.name)?.trim();
  if (!name || name === preset.name) return;
  await savePreset({ ...preset, name, updatedAt: now() });
  await renderPresets();
  drive.syncSoon();
}

async function deletePreset(preset) {
  if (!confirm(`Delete the “${preset.name}” preset?`)) return;
  await savePreset({ ...preset, deleted: true, updatedAt: now() });
  await renderPresets();
  drive.syncSoon();
}

const drive = createDriveSync({
  onStatus(next) {
    driveState = next;
    driveStatus.textContent = next.message;
    driveButton.textContent = next.connected ? "Sync Drive" : "Connect Drive";
    driveButton.disabled = !next.configured;
    renderLibrary().catch(() => {});
  },
  onLibraryChange: renderLibrary,
  onSettingsChange(nextSettings) {
    settings = { ...DEFAULTS, ...nextSettings };
    applySettings({ refreshForm: settingsDialog.open });
    if (settingsDialog.open) renderPresets();
  },
});

fileInput.addEventListener("change", () => importFiles(fileInput.files).catch((error) => showToast(error.message)));
document.querySelector("#welcome-enter").addEventListener("click", () => enterLibrary().catch((error) => showToast(error.message)));
document.querySelector("#brand-home").addEventListener("click", () => showView(welcomeView));
document.querySelector("#library-settings").addEventListener("click", openSettings);
document.querySelector("#reader-settings").addEventListener("click", openSettings);
document.querySelector("#settings-back").addEventListener("click", closeSettings);
document.querySelector("#reader-back").addEventListener("click", returnToLibrary);
readerContents.addEventListener("click", openContents);
readerLocation.addEventListener("click", openContents);
readerLocation.addEventListener("pointerup", () => readerLocation.blur());
document.querySelector("#contents-close").addEventListener("click", () => contentsDialog.close());
document.querySelector("#reader-prev").addEventListener("click", () => navigateReader(-1));
document.querySelector("#reader-next").addEventListener("click", () => navigateReader(1));
driveButton.addEventListener("click", () => (drive.connected ? drive.sync() : drive.connect()).catch((error) => showToast(error.message)));
document.addEventListener("keydown", handleReaderKey);
contentsDialog.addEventListener("close", () => showReaderChrome());
settingsDialog.addEventListener("close", () => showReaderChrome());
readerChrome.addEventListener("pointerenter", () => clearTimeout(readerChromeTimer));
readerChrome.addEventListener("pointerleave", () => showReaderChrome());
readerChrome.addEventListener("pointerup", (event) => {
  event.target.closest("button")?.blur();
  showReaderChrome();
});
readerStage.addEventListener("pointermove", revealChromeForMouse);
readerStage.addEventListener("click", toggleReaderChrome);

let stageTouch;
readerStage.addEventListener("touchstart", (event) => { stageTouch = event.changedTouches[0]; }, { passive: true });
readerStage.addEventListener("touchend", (event) => handleSwipe(stageTouch, event.changedTouches[0]), { passive: true });

for (const themeButton of document.querySelectorAll("[data-theme-choice]")) {
  themeButton.addEventListener("click", () => {
    const theme = themeButton.dataset.themeChoice;
    settings = { ...settings, theme, ...THEME_COLORS[theme], chrome: undefined, updatedAt: now() };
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
document.querySelector("#save-preset").addEventListener("click", storeCurrentPreset);
document.querySelector("#settings-form").addEventListener("submit", (event) => event.preventDefault());

document.querySelector("#pdf-page").addEventListener("change", (event) => {
  const page = Math.min(pdfDocument?.numPages || 1, Math.max(1, Number(event.target.value) || 1));
  renderPdfPage(page).catch((error) => showToast(error.message));
});
document.querySelector("#pdf-zoom-out").addEventListener("click", () => {
  updateSetting("pdfZoom", Math.max(.6, Math.round((settings.pdfZoom - .1) * 10) / 10));
  updatePdfZoomLabel();
  renderPdfPage(Number(document.querySelector("#pdf-page").value)).catch((error) => showToast(error.message));
});
document.querySelector("#pdf-zoom-in").addEventListener("click", () => {
  updateSetting("pdfZoom", Math.min(2.5, Math.round((settings.pdfZoom + .1) * 10) / 10));
  updatePdfZoomLabel();
  renderPdfPage(Number(document.querySelector("#pdf-page").value)).catch((error) => showToast(error.message));
});
document.querySelector("#pdf-brightness").addEventListener("input", (event) => updateSetting("pdfBrightness", Number(event.target.value)));
document.querySelector("#pdf-night").addEventListener("change", (event) => updateSetting("pdfNight", event.target.checked));

window.addEventListener("pagehide", () => flushPosition().catch(() => {}));
window.addEventListener("resize", () => {
  if (currentBook?.format === "txt" && textSource) scheduleTextLayout(currentTxtOffset());
  if (epubRendition) epubRendition.resize();
  if (pdfDocument && currentBook?.format === "pdf") renderPdfPage(Number(document.querySelector("#pdf-page").value)).catch(() => {});
});

async function start() {
  const [storedSettings, welcomeSeen] = await Promise.all([getPreference("reader-settings"), getPreference("welcome-seen-v1")]);
  settings = { ...DEFAULTS, ...storedSettings };
  if (!settings.updatedAt) {
    settings.updatedAt = now();
    await setPreference("reader-settings", settings);
  }
  applySettings();
  await renderLibrary();
  showView(welcomeSeen ? libraryView : welcomeView);
  await drive.initialize();
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}), { once: true });
}
start().catch((error) => showToast(`Moushroom could not start: ${error.message}`));
