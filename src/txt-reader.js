import { findAnnotationMatches, normalizeAnnotationText } from "./annotation-matches.js";
import { decodeTxt } from "./txt-decode.js";
import { findTxtHeadingContext, parseTxtSections } from "./txt-headings.js";

const TXT_PAGE_TURN_MS = 160;
const SCROLL_WINDOW_RADIUS = 3;
const WINDOWED_BLOCK_THRESHOLD = 500;

export function createTxtReader({
  textReader,
  textContent,
  readerLocation,
  readerLocationText,
  formatProgress,
  selectionContext,
  onProgress,
  onQueuePosition,
  onSelectionDraft,
  onClearSelection,
  onError,
}) {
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
  let selectionSettleTimer;
  let activeSettings;
  let activeAnnotations = [];
  let activeUnavailableIds = new Set();
  let isWindowed = false;
  let sectionChunks = [];
  let windowStartSection = 0;
  let windowEndSection = -1;

  function progressAt(offset) {
    return Math.max(0, Math.min(1, offset / Math.max(1, textSource.length)));
  }

  function sectionAt(offset) {
    let low = 0;
    let high = textSections.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (textSections[middle].startOffset <= offset) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  function compareTxtAnnotations(left, right) {
    return left.location.start - right.location.start;
  }

  function estimateLines(text, settings) {
    const width = Math.max(260, Math.min(settings.columnWidth, textReader.clientWidth - settings.margins * 2 || settings.columnWidth));
    const charactersPerLine = Math.max(12, Math.floor(width / settings.fontSize));
    return text.split("\n").reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / charactersPerLine)), 0);
  }

  function estimateSectionEm(section, settings) {
    const titleLines = section.kind ? 3.5 : 0;
    const bodyLines = section.blocks.reduce(
      (sum, block) => sum + estimateLines(block.text, settings) + settings.paragraphSpacing,
      0,
    );
    return Math.max(4, (titleLines + bodyLines) * settings.lineHeight);
  }

  function appendTrackedText(element, text, startOffset, collector) {
    if (!text) return;
    const node = document.createTextNode(text);
    element.append(node);
    const location = { node, start: startOffset, end: startOffset + text.length };
    collector.push(location);
  }

  function trackTxtNode(element, text, startOffset, collector) {
    const endOffset = startOffset + text.length;
    const overlapping = activeAnnotations
      .filter((annotation) => annotation.format === "txt" && !activeUnavailableIds.has(annotation.id)
        && annotation.location.start < endOffset && startOffset < annotation.location.end)
      .sort(compareTxtAnnotations);
    let cursor = startOffset;

    for (const annotation of overlapping) {
      const annotationStart = Math.max(cursor, annotation.location.start, startOffset);
      const annotationEnd = Math.min(annotation.location.end, endOffset);
      if (annotationEnd <= annotationStart) continue;
      appendTrackedText(element, text.slice(cursor - startOffset, annotationStart - startOffset), cursor, collector);
      const mark = document.createElement("mark");
      mark.className = `reader-annotation annotation-${annotation.style}`;
      mark.dataset.annotationId = annotation.id;
      appendTrackedText(mark, text.slice(annotationStart - startOffset, annotationEnd - startOffset), annotationStart, collector);
      element.append(mark);
      cursor = annotationEnd;
    }
    appendTrackedText(element, text.slice(cursor - startOffset), cursor, collector);
  }

  function buildSectionFragment(section, sectionIndex, scrolling, collector) {
    const fragment = document.createDocumentFragment();
    if (section.kind) {
      const heading = document.createElement(section.kind === "volume" ? "h2" : "h3");
      heading.id = `txt-heading-${sectionIndex}`;
      heading.tabIndex = -1;
      trackTxtNode(heading, section.title, section.startOffset, collector);
      fragment.append(heading);
    }
    for (const block of section.blocks) {
      const body = document.createElement("p");
      if (scrolling && !isWindowed && block.text.length > 1000) {
        body.className = "txt-section-body";
        body.style.setProperty("--txt-intrinsic-size", `${estimateLines(block.text, activeSettings) * activeSettings.lineHeight}em`);
      }
      trackTxtNode(body, block.text, block.startOffset, collector);
      fragment.append(body);
    }
    return fragment;
  }

  function resetLocations() {
    textNodeLocations = [];
    textNodeMap = new WeakMap();
  }

  function registerLocations(locations) {
    for (const location of locations) {
      textNodeLocations.push(location);
      textNodeMap.set(location.node, location);
    }
  }

  function rebuildWindowLocations() {
    resetLocations();
    for (let index = windowStartSection; index <= windowEndSection; index += 1) {
      const chunk = sectionChunks[index];
      if (chunk?.hydrated) registerLocations(chunk.locations);
    }
  }

  function hydrateChunk(index) {
    const chunk = sectionChunks[index];
    if (!chunk || chunk.hydrated) return;
    const collector = [];
    const fragment = buildSectionFragment(textSections[index], index, true, collector);
    chunk.element.replaceChildren(fragment);
    chunk.element.style.removeProperty("min-height");
    chunk.element.dataset.hydrated = "true";
    chunk.hydrated = true;
    chunk.locations = collector;
  }

  function dehydrateChunk(index) {
    const chunk = sectionChunks[index];
    if (!chunk || !chunk.hydrated) return;
    const measuredHeight = chunk.element.getBoundingClientRect().height;
    chunk.element.replaceChildren();
    chunk.element.style.minHeight = measuredHeight > 0
      ? `${measuredHeight}px`
      : `${estimateSectionEm(textSections[index], activeSettings)}em`;
    chunk.element.dataset.hydrated = "false";
    chunk.hydrated = false;
    chunk.locations = [];
  }

  function setHydratedWindow(centerIndex, { preserveScrollAnchor = false } = {}) {
    if (!isWindowed || !sectionChunks.length) return;
    const nextStart = Math.max(0, centerIndex - SCROLL_WINDOW_RADIUS);
    const nextEnd = Math.min(textSections.length - 1, centerIndex + SCROLL_WINDOW_RADIUS);
    if (nextStart === windowStartSection && nextEnd === windowEndSection) return;

    const anchorChunk = preserveScrollAnchor ? sectionChunks[centerIndex]?.element : null;
    const anchorTopBefore = anchorChunk ? anchorChunk.getBoundingClientRect().top : 0;

    for (let index = 0; index < sectionChunks.length; index += 1) {
      if (index >= nextStart && index <= nextEnd) hydrateChunk(index);
      else dehydrateChunk(index);
    }

    windowStartSection = nextStart;
    windowEndSection = nextEnd;
    rebuildWindowLocations();

    if (anchorChunk) {
      const delta = anchorChunk.getBoundingClientRect().top - anchorTopBefore;
      if (Math.abs(delta) > 0.5) textReader.scrollTop += delta;
    }
  }

  function visibleChunkIndex() {
    if (!sectionChunks.length) return 0;
    const targetTop = textReader.getBoundingClientRect().top + 16;
    let low = 0;
    let high = sectionChunks.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (sectionChunks[middle].element.getBoundingClientRect().top <= targetTop) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  function nextLayout() {
    return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }

  function findLocation(offset) {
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

  function rectAt(offset) {
    const location = findLocation(offset);
    if (!location?.node.length) return null;
    const local = Math.max(0, Math.min(location.node.length - 1, offset - location.start));
    const range = document.createRange();
    range.setStart(location.node, local);
    range.setEnd(location.node, local + 1);
    return range.getClientRects()[0] || range.getBoundingClientRect();
  }

  function normalizeOffset(offset) {
    const location = findLocation(offset);
    if (!location) return 0;
    return Math.max(location.start, Math.min(location.end - 1, offset));
  }

  function pageForOffset(offset) {
    const rect = rectAt(offset);
    if (!rect) return 0;
    const readerRect = textReader.getBoundingClientRect();
    const absoluteLeft = rect.left - readerRect.left + textReader.scrollLeft;
    return Math.max(0, Math.min(textPageCount - 1, Math.floor(absoluteLeft / Math.max(1, textReader.clientWidth))));
  }

  function firstOffsetOnPage(page) {
    const section = textSections[textSectionIndex];
    if (!page || !textNodeLocations.length) return section.startOffset;
    let low = section.startOffset;
    let high = Math.max(low, section.endOffset - 1);
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (pageForOffset(middle) < page) low = middle + 1;
      else high = middle;
    }
    return normalizeOffset(low);
  }

  function scrollToPage(left, behavior) {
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

  function updateLocation(offset) {
    const { volume, chapter, sectionIndex } = findTxtHeadingContext(textSections, offset);
    const label = [volume?.title, chapter?.title].filter(Boolean).join(" · ");
    currentTextSectionIndex = sectionIndex;
    readerLocationText.textContent = label;
    readerLocation.hidden = !label;
    readerLocation.setAttribute("aria-label", label ? `Open Contents at ${label}` : "Open Contents");
  }

  function setPage(page, { behavior = "smooth", save = true, anchor } = {}) {
    textPageIndex = Math.max(0, Math.min(textPageCount - 1, page));
    scrollToPage(textPageIndex * textReader.clientWidth, behavior);
    const offset = Number.isFinite(anchor) ? anchor : firstOffsetOnPage(textPageIndex);
    const progress = progressAt(offset);
    if (save) onQueuePosition({ offset }, progress);
    onProgress(progress, `Page ${textPageIndex + 1} of ${textPageCount} · ${formatProgress(progress)}`);
    updateLocation(offset);
  }

  function setPageDimensions() {
    const width = Math.max(1, textReader.clientWidth);
    const maximumInset = Math.max(12, (width - 260) / 2);
    const inset = Math.min(maximumInset, Math.max(activeSettings.margins, (width - activeSettings.columnWidth) / 2));
    textContent.style.setProperty("--txt-page-inset", `${inset}px`);
    textContent.style.setProperty("--txt-page-column", `${Math.max(1, width - inset * 2)}px`);
  }

  function restoreScrolledOffset(offset) {
    const targetSection = sectionAt(offset);
    if (isWindowed && !sectionChunks[targetSection]?.hydrated) {
      setHydratedWindow(targetSection);
    }
    const rect = rectAt(offset);
    if (rect) {
      const readerRect = textReader.getBoundingClientRect();
      textReader.scrollTop = Math.max(0, textReader.scrollTop + rect.top - readerRect.top - Math.min(40, readerRect.height * 0.08));
      return;
    }
    if (isWindowed && sectionChunks[targetSection]) {
      sectionChunks[targetSection].element.scrollIntoView({ block: "start" });
    }
  }

  function offsetAtViewport() {
    const readerRect = textReader.getBoundingClientRect();
    const contentRect = textContent.getBoundingClientRect();
    const x = Math.min(readerRect.right - 8, Math.max(readerRect.left + 8, contentRect.left + 8));
    const step = Math.max(18, activeSettings.fontSize * activeSettings.lineHeight);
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

  function currentOffset() {
    if (!textSource) return 0;
    if (textRenderMode === "pages") return firstOffsetOnPage(textPageIndex);
    return offsetAtViewport() ?? Math.round((textReader.scrollTop / Math.max(1, textReader.scrollHeight - textReader.clientHeight)) * textSource.length);
  }

  function onTextScroll() {
    if (textScrollFrame) return;
    textScrollFrame = requestAnimationFrame(() => {
      textScrollFrame = undefined;
      if (isWindowed) {
        const currentChunk = visibleChunkIndex();
        const nearStart = currentChunk <= windowStartSection + 1 && windowStartSection > 0;
        const nearEnd = currentChunk >= windowEndSection - 1 && windowEndSection < textSections.length - 1;
        if (nearStart || nearEnd) {
          setHydratedWindow(currentChunk, { preserveScrollAnchor: true });
        }
      }
      const offset = currentOffset();
      onQueuePosition({ offset }, progressAt(offset));
      updateLocation(offset);
    });
  }

  async function renderScrolled(offset) {
    resetLocations();
    sectionChunks = [];
    windowStartSection = 0;
    windowEndSection = -1;
    textReader.removeEventListener("scroll", onTextScroll);
    textReader.classList.remove("paged");
    textRenderMode = "scroll";

    const fragment = document.createDocumentFragment();
    if (!isWindowed) {
      const collector = [];
      textSections.forEach((section, index) => {
        fragment.append(buildSectionFragment(section, index, true, collector));
      });
      registerLocations(collector);
    } else {
      const center = sectionAt(offset);
      windowStartSection = Math.max(0, center - SCROLL_WINDOW_RADIUS);
      windowEndSection = Math.min(textSections.length - 1, center + SCROLL_WINDOW_RADIUS);

      textSections.forEach((section, index) => {
        const element = document.createElement("section");
        element.className = "txt-chapter-chunk";
        element.dataset.sectionIndex = String(index);
        const chunk = { element, hydrated: false, locations: [] };
        sectionChunks.push(chunk);
        if (index >= windowStartSection && index <= windowEndSection) {
          const collector = [];
          element.append(buildSectionFragment(section, index, true, collector));
          element.dataset.hydrated = "true";
          chunk.hydrated = true;
          chunk.locations = collector;
        } else {
          element.style.minHeight = `${estimateSectionEm(section, activeSettings)}em`;
          element.dataset.hydrated = "false";
        }
        fragment.append(element);
      });
      rebuildWindowLocations();
    }

    textContent.replaceChildren(fragment);
    textReader.scrollTo({ top: 0, left: 0, behavior: "auto" });
    textReader.addEventListener("scroll", onTextScroll, { passive: true });
    await nextLayout();
    restoreScrolledOffset(offset);
    textReader.focus({ preventScroll: true });
    onProgress(progressAt(offset));
    updateLocation(offset);
  }

  async function renderPaged(sectionIndex, offset, { lastPage = false, save = false } = {}) {
    textSectionIndex = Math.max(0, Math.min(textSections.length - 1, sectionIndex));
    resetLocations();
    sectionChunks = [];
    textReader.removeEventListener("scroll", onTextScroll);
    textReader.classList.add("paged");
    textRenderMode = "pages";
    setPageDimensions();
    const collector = [];
    const fragment = buildSectionFragment(textSections[textSectionIndex], textSectionIndex, false, collector);
    registerLocations(collector);
    textContent.replaceChildren(fragment);
    textReader.scrollTo({ top: 0, left: 0, behavior: "auto" });
    await nextLayout();
    textPageCount = Math.max(1, Math.ceil((textContent.scrollWidth - 1) / Math.max(1, textReader.clientWidth)));
    const page = lastPage ? textPageCount - 1 : pageForOffset(offset);
    setPage(page, { behavior: "auto", save, anchor: lastPage ? undefined : offset });
    textReader.focus({ preventScroll: true });
  }

  async function renderAt(offset) {
    const safeOffset = Math.max(0, Math.min(textSource.length, Number(offset) || 0));
    if (activeSettings.txtMode === "scroll") return renderScrolled(safeOffset);
    return renderPaged(sectionAt(safeOffset), safeOffset);
  }

  async function relayoutPaged(offset) {
    setPageDimensions();
    await nextLayout();
    textPageCount = Math.max(1, Math.ceil((textContent.scrollWidth - 1) / Math.max(1, textReader.clientWidth)));
    setPage(pageForOffset(offset), { behavior: "auto", save: false, anchor: offset });
  }

  function scheduleLayout(offset, settings, annotations, unavailableIds) {
    if (!textSource) return;
    activeSettings = settings;
    if (annotations) activeAnnotations = annotations;
    if (unavailableIds) activeUnavailableIds = unavailableIds;
    cancelAnimationFrame(textLayoutFrame);
    textLayoutFrame = requestAnimationFrame(() => {
      textLayoutFrame = undefined;
      const work = textRenderMode !== activeSettings.txtMode
        ? renderAt(offset)
        : textRenderMode === "pages"
          ? relayoutPaged(offset)
          : nextLayout().then(() => restoreScrolledOffset(offset));
      work.catch((error) => onError?.(error));
    });
  }

  function readSelection() {
    const selection = document.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    const startLocation = textNodeMap.get(range.startContainer);
    const endLocation = textNodeMap.get(range.endContainer);
    if (!startLocation || !endLocation) return null;
    let start = startLocation.start + range.startOffset;
    let end = endLocation.start + range.endOffset;
    if (end < start) [start, end] = [end, start];
    const raw = textSource.slice(start, end);
    const leading = raw.match(/^\s*/u)?.[0].length || 0;
    const trailing = raw.match(/\s*$/u)?.[0].length || 0;
    start += leading;
    end -= trailing;
    if (end <= start) return null;
    const { volume, chapter } = findTxtHeadingContext(textSections, start);
    const locationLabel = [volume?.title, chapter?.title].filter(Boolean).join(" · ") || `Around ${formatProgress(progressAt(start))}`;
    return {
      format: "txt",
      location: { start, end },
      ...selectionContext(textSource, start, end),
      locationLabel,
      progress: progressAt(start),
      selectionWindow: window,
      rect: range.getBoundingClientRect(),
    };
  }

  function captureSelection({ suspended = false, annotationMode = null, currentDraft = null } = {}) {
    if (!textSource || suspended) return;
    const draft = readSelection();
    clearTimeout(selectionSettleTimer);
    if (draft) {
      onSelectionDraft(draft);
      if (textRenderMode === "pages") {
        selectionSettleTimer = setTimeout(() => {
          if (readSelection() && currentDraft?.() === draft) {
            setPage(Math.round(textReader.scrollLeft / Math.max(1, textReader.clientWidth)), { behavior: "auto", save: false });
          }
        }, 150);
      }
    } else if (currentDraft?.()?.format === "txt" && !annotationMode) {
      selectionSettleTimer = setTimeout(() => {
        if (!readSelection() && currentDraft?.()?.format === "txt" && !annotationMode) onClearSelection();
      }, 150);
    }
  }

  function snapCurrentPage() {
    if (textRenderMode === "pages") {
      setPage(textPageIndex, { behavior: "auto", save: false });
    }
  }

  function clearSelectionTimer() {
    clearTimeout(selectionSettleTimer);
  }

  async function jumpToOffset(offset) {
    if (textRenderMode === "pages") await renderPaged(sectionAt(offset), offset, { save: true });
    else {
      restoreScrolledOffset(offset);
      onQueuePosition({ offset }, progressAt(offset));
      updateLocation(offset);
    }
  }

  async function jumpToSection(sectionIndex) {
    const offset = textSections[sectionIndex]?.startOffset || 0;
    if (textRenderMode === "pages") await renderPaged(sectionIndex, offset, { save: true });
    else {
      restoreScrolledOffset(offset);
      onQueuePosition({ offset }, progressAt(offset));
      updateLocation(offset);
    }
  }

  async function selectRange(startOffset, endOffset) {
    await jumpToOffset(startOffset);
    const start = findLocation(startOffset);
    const end = findLocation(endOffset - 1);
    if (!start || !end) return false;
    const range = document.createRange();
    range.setStart(start.node, startOffset - start.start);
    range.setEnd(end.node, endOffset - end.start);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  }

  function renderContents(container, makeButton, onSelect) {
    container.replaceChildren();
    const beginning = makeButton("Beginning of book", "toc-link toc-start", () => onSelect(() => jumpToSection(0)));
    if (!textSections[currentTextSectionIndex]?.kind) beginning.setAttribute("aria-current", "location");
    container.append(beginning);
    const groups = [];
    let current = { volume: null, chapters: [] };
    for (const heading of textHeadings) {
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
          const start = makeButton("Start of volume", "toc-link toc-start", () => onSelect(() => jumpToSection(section.volume.sectionIndex)));
          start.setAttribute("aria-label", `Go to ${section.volume.title}`);
          if (section.volume.sectionIndex === currentTextSectionIndex) start.setAttribute("aria-current", "location");
          chapters.append(start);
        }
        for (const heading of section.chapters) {
          const link = makeButton(heading.title, "toc-link", () => onSelect(() => jumpToSection(heading.sectionIndex)));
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
      container.append(group);
    }
  }

  async function open(book, fileBlob, { settings, annotations }) {
    activeSettings = settings;
    activeAnnotations = annotations;
    ({ text: textSource, sections: textSections } = parseTxtSections(decodeTxt(await fileBlob.arrayBuffer())));
    const totalBlocks = textSections.reduce((sum, section) => sum + section.blocks.length, 0);
    isWindowed = totalBlocks > WINDOWED_BLOCK_THRESHOLD;

    activeUnavailableIds = new Set(
      annotations
        .filter((annotation) => !annotation.deleted && annotation.format === "txt"
          && normalizeAnnotationText(textSource.slice(annotation.location.start, annotation.location.end)) !== normalizeAnnotationText(annotation.quote))
        .map((annotation) => annotation.id),
    );

    textContent.lang = /[\u4e00-\u9fff]/u.test(textSource.slice(0, 4000)) ? "zh-CN" : "en";
    textHeadings = textSections.flatMap((section, sectionIndex) => (section.kind ? [{
      id: `txt-heading-${sectionIndex}`,
      kind: section.kind,
      title: section.title,
      offset: section.startOffset,
      sectionIndex,
    }] : []));

    const legacyProgress = book.position?.scrollFraction;
    const savedOffset = Number.isFinite(book.position?.offset)
      ? book.position.offset
      : Math.round((Number.isFinite(legacyProgress) ? legacyProgress : book.progress || 0) * textSource.length);

    await renderAt(savedOffset);
    if (!Number.isFinite(book.position?.offset)) {
      onQueuePosition({ offset: savedOffset }, progressAt(savedOffset));
      if (textRenderMode === "pages") setPage(textPageIndex, { behavior: "auto", save: false, anchor: savedOffset });
    }
    return { hasContents: textHeadings.length > 0, unavailableIds: activeUnavailableIds };
  }

  async function navigate(direction) {
    if (textRenderMode === "pages") {
      if (direction > 0 && textPageIndex < textPageCount - 1) return setPage(textPageIndex + 1);
      if (direction < 0 && textPageIndex > 0) return setPage(textPageIndex - 1);
      const nextSection = textSectionIndex + direction;
      if (nextSection < 0 || nextSection >= textSections.length) return;
      await renderPaged(nextSection, textSections[nextSection].startOffset, { lastPage: direction < 0, save: true });
    } else {
      textReader.scrollBy({ top: direction * textReader.clientHeight * 0.82, behavior: "smooth" });
    }
  }

  function findMatches(annotation) {
    return findAnnotationMatches(textSource, { ...annotation, offset: annotation.location.start }).map((match) => {
      const { volume, chapter } = findTxtHeadingContext(textSections, match.start);
      const progress = progressAt(match.start);
      return {
        format: "txt",
        location: { start: match.start, end: match.end },
        ...selectionContext(textSource, match.start, match.end),
        locationLabel: [volume?.title, chapter?.title].filter(Boolean).join(" · ") || `Around ${formatProgress(progress)}`,
        progress,
        contextScore: match.contextScore,
      };
    });
  }

  function validateAnnotation(annotation) {
    return normalizeAnnotationText(textSource.slice(annotation.location.start, annotation.location.end)) === normalizeAnnotationText(annotation.quote);
  }

  function computeUnavailableIds(annotations) {
    return new Set(
      annotations
        .filter((annotation) => !annotation.deleted && annotation.format === "txt" && !validateAnnotation(annotation))
        .map((annotation) => annotation.id),
    );
  }

  async function refresh(targetOffset, settings, annotations, unavailableIds) {
    if (!textSource) return;
    activeSettings = settings;
    activeAnnotations = annotations;
    activeUnavailableIds = unavailableIds;
    await renderAt(targetOffset ?? currentOffset());
  }

  function cleanup() {
    clearTimeout(selectionSettleTimer);
    textReader.removeEventListener("scroll", onTextScroll);
    cancelAnimationFrame(textLayoutFrame);
    cancelAnimationFrame(textScrollFrame);
    cancelAnimationFrame(textPageAnimation);
    textContent.replaceChildren();
    textContent.removeAttribute("lang");
    textHeadings = [];
    textSource = "";
    textSections = [];
    sectionChunks = [];
    windowStartSection = 0;
    windowEndSection = -1;
    isWindowed = false;
    currentTextSectionIndex = 0;
    resetLocations();
    textRenderMode = undefined;
    textReader.classList.remove("paged");
    textContent.style.removeProperty("--txt-page-inset");
    textContent.style.removeProperty("--txt-page-column");
    activeAnnotations = [];
    activeUnavailableIds = new Set();
  }

  return {
    open,
    navigate,
    jumpToOffset,
    jumpToSection,
    renderContents,
    captureSelection,
    snapCurrentPage,
    clearSelectionTimer,
    selectRange,
    findMatches,
    validateAnnotation,
    computeUnavailableIds,
    scheduleLayout,
    refresh,
    cleanup,
    getOffset: currentOffset,
    get hasSource() { return Boolean(textSource); },
    focus() { textReader.focus({ preventScroll: true }); },
  };
}
