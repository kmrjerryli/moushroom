import { EpubCFI } from "epubjs";
import { normalizeAnnotationText } from "./annotation-matches.js";
import { deleteAnnotation, listAnnotations, saveAnnotation } from "./db.js";

function now() {
  return new Date().toISOString();
}

export function createAnnotationsController({
  annotationsDialog,
  annotationsList,
  annotationsCount,
  selectionActions,
  selectionInstruction,
  selectionHighlight,
  selectionUnderline,
  selectionReanchorApply,
  makeButton,
  getCurrentBook,
  getSettings,
  getTxtReader,
  getEpubReader,
  onBeforeOpenDialog,
  onFocusReader,
  onShowChrome,
  onScheduleSync,
  showToast,
  confirmDialog,
  openModal,
  closeModal,
  formatProgress,
}) {
  let currentAnnotations = [];
  let unavailableAnnotationIds = new Set();
  let expandedAnnotationId;
  let editingNoteId;
  let noteDraft = "";
  let noteOriginal = "";
  let selectionDraft;
  let annotationMode;
  let suggestionState = new Map();

  function activeAnnotations() {
    return currentAnnotations.filter((annotation) => !annotation.deleted);
  }

  function annotationById(id) {
    return currentAnnotations.find((annotation) => annotation.id === id);
  }

  function compareAnnotations(left, right) {
    if (left.format === "txt" && right.format === "txt") return left.location.start - right.location.start;
    if (left.format === "epub" && right.format === "epub") {
      try {
        return new EpubCFI().compare(left.location.cfi, right.location.cfi);
      } catch {
        // Fall through to the saved progress when either CFI is no longer readable.
      }
    }
    return (left.progress || 0) - (right.progress || 0) || String(left.createdAt).localeCompare(String(right.createdAt));
  }

  function annotationRangesOverlap(left, right) {
    if (left.format !== right.format) return false;
    if (left.format === "txt") {
      return left.location.start < right.location.end && right.location.start < left.location.end;
    }
    try {
      const comparison = new EpubCFI();
      const leftStart = new EpubCFI(left.location.cfi);
      const leftEnd = new EpubCFI(left.location.cfi);
      const rightStart = new EpubCFI(right.location.cfi);
      const rightEnd = new EpubCFI(right.location.cfi);
      leftStart.collapse(true);
      leftEnd.collapse(false);
      rightStart.collapse(true);
      rightEnd.collapse(false);
      return comparison.compare(leftStart, rightEnd) < 0 && comparison.compare(rightStart, leftEnd) < 0;
    } catch {
      return false;
    }
  }

  function overlapsExistingAnnotation(candidate, excludedId) {
    return activeAnnotations().some((annotation) => annotation.id !== excludedId && annotationRangesOverlap(candidate, annotation));
  }

  function annotationLocationLabel(annotation) {
    return annotation.locationLabel || `Around ${formatProgress(annotation.progress)}`;
  }

  async function loadForBook(bookId) {
    currentAnnotations = bookId ? await listAnnotations(bookId) : [];
    currentAnnotations.sort(compareAnnotations);
    return currentAnnotations;
  }

  async function storeAnnotation(annotation) {
    await saveAnnotation(annotation);
    const index = currentAnnotations.findIndex((candidate) => candidate.id === annotation.id);
    if (index >= 0) currentAnnotations[index] = annotation;
    else currentAnnotations.push(annotation);
    currentAnnotations.sort(compareAnnotations);
    onScheduleSync?.();
  }

  function showSelectionActions(rect) {
    const reanchoring = Boolean(annotationMode);
    selectionActions.classList.toggle("reanchor-mode", reanchoring);
    selectionHighlight.hidden = reanchoring;
    selectionUnderline.hidden = reanchoring;
    selectionReanchorApply.hidden = !reanchoring || !selectionDraft;
    selectionInstruction.hidden = !reanchoring || Boolean(selectionDraft);
    selectionInstruction.textContent = annotationMode?.kind === "preview" ? "Review suggested passage" : "Select replacement passage";
    if (!reanchoring && rect) {
      selectionActions.style.setProperty("--selection-left", `${Math.max(90, Math.min(innerWidth - 90, rect.left + rect.width / 2))}px`);
      selectionActions.style.setProperty("--selection-top", `${Math.max(72, rect.top)}px`);
    }
    selectionActions.hidden = false;
    onShowChrome?.({ autoHide: false });
  }

  function clearSelectionDraft() {
    getTxtReader().clearSelectionTimer();
    const restoreTxtPage = selectionDraft?.format === "txt";
    if (selectionDraft?.previewCfi) getEpubReader().removePreviewHighlight(selectionDraft.previewCfi);
    selectionDraft?.selectionWindow?.getSelection()?.removeAllRanges();
    selectionDraft = undefined;
    if (!annotationMode) selectionActions.hidden = true;
    if (restoreTxtPage) getTxtReader().snapCurrentPage();
  }

  function cancelAnnotationMode({ reopen = true } = {}) {
    const annotationId = annotationMode?.annotationId;
    clearSelectionDraft();
    annotationMode = undefined;
    selectionActions.hidden = true;
    if (reopen && annotationId && getCurrentBook()) {
      open(annotationId).catch((error) => showToast(error.message));
    }
  }

  function acceptSelectionDraft(draft) {
    const excludedId = annotationMode?.annotationId;
    if (overlapsExistingAnnotation(draft, excludedId)) {
      draft.selectionWindow?.getSelection()?.removeAllRanges();
      selectionDraft = undefined;
      if (draft.format === "txt") getTxtReader().snapCurrentPage();
      showToast("Annotations cannot overlap.");
      if (annotationMode) showSelectionActions();
      else selectionActions.hidden = true;
      return;
    }
    selectionDraft = draft;
    showSelectionActions(draft.rect);
  }

  function annotationRecord(draft, style) {
    const book = getCurrentBook();
    const existing = annotationMode ? annotationById(annotationMode.annotationId) : null;
    return {
      ...existing,
      id: existing?.id || crypto.randomUUID(),
      bookId: book.id,
      bookDriveFileId: book.driveFileId || existing?.bookDriveFileId || null,
      format: draft.format,
      style: existing?.style || style,
      location: draft.location,
      quote: draft.quote,
      prefix: draft.prefix,
      suffix: draft.suffix,
      locationLabel: draft.locationLabel,
      progress: draft.progress,
      note: existing?.note || "",
      createdAt: existing?.createdAt || now(),
      updatedAt: now(),
      deleted: false,
    };
  }

  async function refreshSurface(targetOffset) {
    const book = getCurrentBook();
    const settings = getSettings();
    const txtReader = getTxtReader();
    const epubReader = getEpubReader();
    if (book?.format === "txt" && txtReader.hasSource) {
      await txtReader.refresh(targetOffset, settings, currentAnnotations, unavailableAnnotationIds);
    }
    if (book?.format === "epub") {
      epubReader.renderAnnotations(currentAnnotations, unavailableAnnotationIds, settings);
    }
    if (annotationsDialog.open) renderAnnotations();
  }

  async function saveSelectionAs(style) {
    const book = getCurrentBook();
    if (!selectionDraft || !book) return;
    const draft = selectionDraft;
    const reanchoring = Boolean(annotationMode);
    const record = annotationRecord(draft, style);
    clearSelectionDraft();
    annotationMode = undefined;
    selectionActions.hidden = true;
    unavailableAnnotationIds.delete(record.id);
    await storeAnnotation(record);
    await refreshSurface(draft.format === "txt" ? draft.location.start : undefined);
    if (reanchoring) await open(record.id);
    else onShowChrome?.();
  }

  async function discardNoteChanges() {
    if (!editingNoteId || noteDraft === noteOriginal) {
      editingNoteId = undefined;
      noteDraft = "";
      noteOriginal = "";
      return true;
    }
    const discard = await confirmDialog({
      title: "Discard note edits",
      message: "Discard the unsaved Note changes?",
      confirmLabel: "Discard",
      danger: true,
    });
    if (discard) {
      editingNoteId = undefined;
      noteDraft = "";
      noteOriginal = "";
      return true;
    }
    return false;
  }

  async function close() {
    if (!(await discardNoteChanges())) return false;
    closeModal(annotationsDialog);
    return true;
  }

  async function open(annotationId) {
    if (!(await discardNoteChanges())) return;
    onBeforeOpenDialog?.();
    expandedAnnotationId = annotationId || expandedAnnotationId;
    renderAnnotations();
    onShowChrome?.({ autoHide: false });
    openModal(annotationsDialog);
    if (annotationId) {
      requestAnimationFrame(() => {
        const summary = annotationsList.querySelector(`[data-annotation-id="${CSS.escape(annotationId)}"] .annotation-summary`);
        summary?.scrollIntoView({ block: "center" });
        summary?.focus({ preventScroll: true });
      });
    }
  }

  async function toggleAnnotationCard(annotationId) {
    if (editingNoteId && !(await discardNoteChanges())) return;
    expandedAnnotationId = expandedAnnotationId === annotationId ? undefined : annotationId;
    renderAnnotations();
    if (expandedAnnotationId) {
      requestAnimationFrame(() => annotationsList.querySelector(`[data-annotation-id="${CSS.escape(annotationId)}"] .annotation-summary`)?.focus());
    }
  }

  async function beginNoteEdit(annotation) {
    if (!(await discardNoteChanges())) return;
    expandedAnnotationId = annotation.id;
    editingNoteId = annotation.id;
    noteOriginal = annotation.note || "";
    noteDraft = noteOriginal;
    renderAnnotations();
    requestAnimationFrame(() => annotationsList.querySelector("textarea")?.focus());
  }

  async function commitNote(annotation) {
    const updated = { ...annotation, note: noteDraft.trim(), updatedAt: now() };
    editingNoteId = undefined;
    noteDraft = "";
    noteOriginal = "";
    await storeAnnotation(updated);
    renderAnnotations();
  }

  async function changeAnnotationStyle(annotation) {
    if (!(await discardNoteChanges())) return;
    const updated = { ...annotation, style: annotation.style === "highlight" ? "underline" : "highlight", updatedAt: now() };
    await storeAnnotation(updated);
    await refreshSurface();
  }

  async function removeAnnotation(annotation) {
    if (!(await discardNoteChanges())) return;
    const confirmed = await confirmDialog({
      title: "Delete annotation",
      message: "Delete this Annotation and its Note?",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!confirmed) return;

    const book = getCurrentBook();
    if (annotation.bookDriveFileId || book?.driveFileId) {
      await storeAnnotation({
        ...annotation,
        bookDriveFileId: annotation.bookDriveFileId || book.driveFileId,
        deleted: true,
        updatedAt: now(),
      });
    } else {
      await deleteAnnotation(annotation.id);
      currentAnnotations = currentAnnotations.filter((candidate) => candidate.id !== annotation.id);
    }
    unavailableAnnotationIds.delete(annotation.id);
    expandedAnnotationId = undefined;
    await refreshSurface();
  }

  function annotationButton(label, action, className = "") {
    return makeButton(label, className, () => Promise.resolve(action()).catch((error) => showToast(error.message)));
  }

  function renderAnnotationContext(annotation) {
    const context = document.createElement("blockquote");
    context.className = "annotation-context";
    const before = document.createElement("span");
    before.textContent = annotation.prefix || "";
    const passage = document.createElement("mark");
    passage.textContent = annotation.quote;
    const after = document.createElement("span");
    after.textContent = annotation.suffix || "";
    context.append(before, passage, after);
    return context;
  }

  function renderNote(annotation, details) {
    if (editingNoteId === annotation.id) {
      const editor = document.createElement("div");
      editor.className = "note-editor";
      const textarea = document.createElement("textarea");
      textarea.setAttribute("aria-label", "Note");
      textarea.value = noteDraft;
      textarea.addEventListener("input", () => { noteDraft = textarea.value; });
      const actions = document.createElement("div");
      actions.className = "annotation-actions";
      actions.append(
        annotationButton("Save", () => commitNote(annotation), "primary-button"),
        annotationButton("Cancel", () => {
          editingNoteId = undefined;
          noteDraft = "";
          noteOriginal = "";
          renderAnnotations();
        }),
      );
      editor.append(textarea, actions);
      details.append(editor);
    } else if (annotation.note) {
      const note = document.createElement("p");
      note.className = "note-text";
      note.textContent = annotation.note;
      details.append(note);
    }
  }

  function renderMoreActions(annotation, unavailable) {
    const more = document.createElement("details");
    more.className = "annotation-more";
    const summary = document.createElement("summary");
    summary.textContent = "More";
    const menu = document.createElement("div");
    menu.className = "annotation-more-menu";
    menu.append(annotationButton(`Change to ${annotation.style === "highlight" ? "underline" : "highlight"}`, () => changeAnnotationStyle(annotation)));
    if (!unavailable) menu.append(annotationButton("Re-anchor", () => startManualReanchor(annotation)));
    menu.append(annotationButton("Delete annotation", () => removeAnnotation(annotation), "remove-button"));
    more.append(summary, menu);
    return more;
  }

  async function goToAnnotation(annotation) {
    if (!(await discardNoteChanges())) return;
    closeModal(annotationsDialog);
    try {
      if (annotation.format === "txt") {
        const txtReader = getTxtReader();
        if (!txtReader.validateAnnotation(annotation)) throw new Error("Location unavailable");
        await txtReader.jumpToOffset(annotation.location.start);
      } else {
        await getEpubReader().validateAndDisplayAnnotation(annotation);
      }
      unavailableAnnotationIds.delete(annotation.id);
      onFocusReader?.();
    } catch {
      unavailableAnnotationIds.add(annotation.id);
      await open(annotation.id);
      showToast("This Annotation's location is unavailable.");
    }
  }

  async function startManualReanchor(annotation) {
    if (!(await discardNoteChanges())) return;
    closeModal(annotationsDialog);
    clearSelectionDraft();
    annotationMode = { kind: "manual", annotationId: annotation.id };
    showSelectionActions();
    onFocusReader?.();
  }

  async function findMatchingPassages(annotation) {
    suggestionState.set(annotation.id, { loading: true, matches: [] });
    renderAnnotations();
    try {
      const matches = annotation.format === "txt"
        ? getTxtReader().findMatches(annotation)
        : await getEpubReader().findMatches(annotation);
      suggestionState.set(annotation.id, { loading: false, matches });
    } catch (error) {
      suggestionState.set(annotation.id, { loading: false, matches: [], error: error.message });
    }
    renderAnnotations();
  }

  async function previewReanchor(annotation, suggestion) {
    if (!(await discardNoteChanges())) return;
    closeModal(annotationsDialog);
    annotationMode = { kind: "preview", annotationId: annotation.id };
    selectionDraft = suggestion;
    if (suggestion.format === "txt") {
      const ok = await getTxtReader().selectRange(suggestion.location.start, suggestion.location.end);
      if (ok) selectionDraft = { ...suggestion, selectionWindow: window };
    } else {
      await getEpubReader().previewHighlight(suggestion.location.cfi, getSettings());
      selectionDraft = { ...suggestion, previewCfi: suggestion.location.cfi };
    }
    showSelectionActions();
    onFocusReader?.();
  }

  function renderSuggestions(annotation, details) {
    const state = suggestionState.get(annotation.id);
    if (!state) return;
    const suggestions = document.createElement("div");
    suggestions.className = "annotation-suggestions";
    if (state.loading) suggestions.textContent = "Looking for exact matches…";
    else if (state.error) suggestions.textContent = `Matching stopped: ${state.error}`;
    else if (!state.matches.length) suggestions.textContent = "No exact matches found. Re-anchor manually instead.";
    else {
      for (const suggestion of state.matches) {
        const candidate = document.createElement("button");
        candidate.type = "button";
        candidate.className = "suggestion-button";
        const location = document.createElement("strong");
        location.textContent = suggestion.locationLabel;
        const excerpt = document.createElement("small");
        excerpt.textContent = `${suggestion.prefix.slice(-70)}${suggestion.quote}${suggestion.suffix.slice(0, 70)}`;
        candidate.append(location, excerpt);
        candidate.addEventListener("click", () => previewReanchor(annotation, suggestion).catch((error) => showToast(error.message)));
        suggestions.append(candidate);
      }
    }
    details.append(suggestions);
  }

  function renderAnnotationCard(annotation) {
    const unavailable = unavailableAnnotationIds.has(annotation.id);
    const card = document.createElement("article");
    card.className = "annotation-card";
    card.dataset.annotationId = annotation.id;
    const summary = document.createElement("button");
    summary.type = "button";
    summary.className = "annotation-summary";
    summary.setAttribute("aria-expanded", String(expandedAnnotationId === annotation.id));
    summary.addEventListener("click", () => {
      toggleAnnotationCard(annotation.id).catch((error) => showToast(error.message));
    });
    const meta = document.createElement("span");
    meta.className = "annotation-meta";
    const location = document.createElement("span");
    location.textContent = annotationLocationLabel(annotation);
    if (unavailable) {
      location.textContent = "Location unavailable";
      location.className = "annotation-unavailable";
    }
    const style = document.createElement("span");
    style.className = "annotation-style";
    style.textContent = annotation.style === "highlight" ? "Highlight" : "Underline";
    meta.append(location, style);
    const preview = document.createElement("span");
    preview.className = "annotation-preview";
    preview.textContent = annotation.quote;
    summary.append(meta, preview);
    if (annotation.note) {
      const notePreview = document.createElement("span");
      notePreview.className = "annotation-note-preview";
      notePreview.textContent = annotation.note;
      summary.append(notePreview);
    }
    card.append(summary);

    if (expandedAnnotationId === annotation.id) {
      const details = document.createElement("div");
      details.className = "annotation-details";
      details.append(renderAnnotationContext(annotation));
      renderNote(annotation, details);
      const actions = document.createElement("div");
      actions.className = "annotation-actions";
      if (unavailable) {
        actions.append(
          annotationButton("Find matching passage", () => findMatchingPassages(annotation)),
          annotationButton("Re-anchor manually", () => startManualReanchor(annotation)),
        );
      } else {
        actions.append(annotationButton("Go to passage", () => goToAnnotation(annotation)));
      }
      actions.append(
        annotationButton(annotation.note ? "Edit note" : "Add note", () => beginNoteEdit(annotation)),
        renderMoreActions(annotation, unavailable),
      );
      details.append(actions);
      renderSuggestions(annotation, details);
      card.append(details);
    }
    return card;
  }

  function renderAnnotations() {
    const annotations = activeAnnotations().sort(compareAnnotations);
    annotationsCount.textContent = `(${annotations.length})`;
    annotationsList.replaceChildren();
    if (!annotations.length) {
      const empty = document.createElement("div");
      empty.className = "annotation-empty";
      const title = document.createElement("strong");
      title.textContent = "No Annotations yet";
      const guidance = document.createElement("span");
      guidance.textContent = "Select text, then choose Highlight or Underline.";
      empty.append(title, guidance);
      annotationsList.append(empty);
      return;
    }
    annotationsList.append(...annotations.map(renderAnnotationCard));
  }

  async function syncReloaded() {
    const book = getCurrentBook();
    if (!book) return;
    await loadForBook(book.id);
    if (book.format === "txt" && getTxtReader().hasSource) {
      unavailableAnnotationIds = getTxtReader().computeUnavailableIds(currentAnnotations);
    }
    await refreshSurface();
  }

  function reset() {
    closeModal(annotationsDialog);
    currentAnnotations = [];
    unavailableAnnotationIds = new Set();
    expandedAnnotationId = undefined;
    editingNoteId = undefined;
    noteDraft = "";
    noteOriginal = "";
    suggestionState = new Map();
    cancelAnnotationMode({ reopen: false });
  }

  return {
    loadForBook,
    open,
    close,
    discardNoteChanges,
    clearSelectionDraft,
    cancelAnnotationMode,
    acceptSelectionDraft,
    saveSelectionAs,
    renderAnnotations,
    refreshSurface,
    syncReloaded,
    showSelectionActions,
    reset,
    setUnavailableIds(ids) { unavailableAnnotationIds = ids; },
    get list() { return currentAnnotations; },
    get unavailableIds() { return unavailableAnnotationIds; },
    get selectionDraft() { return selectionDraft; },
    get mode() { return annotationMode; },
  };
}
