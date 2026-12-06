import ePub, { EpubCFI } from "epubjs";
import { findAnnotationMatches, normalizeAnnotationText } from "./annotation-matches.js";
import { getEpubLocations, saveEpubLocations } from "./db.js";

function normalizeHref(href) {
  return String(href || "").split("#")[0].replace(/^(?:\.\.\/|\.\/)+/, "");
}

function flattenToc(entries, out = []) {
  for (const entry of entries || []) {
    out.push(entry);
    if (entry.subitems?.length) flattenToc(entry.subitems, out);
  }
  return out;
}

export function createEpubReader({
  epubReader,
  readerLocation,
  readerLocationText,
  formatProgress,
  onQueuePosition,
  onSelectionDraft,
  onAnnotationActivate,
  onContentsReady,
  onToggleChrome,
  onRevealChrome,
  onKeyUp,
  onSwipe,
}) {
  let epubPublication;
  let epubRendition;
  let renderedEpubAnnotations = new Map();
  let openToken = 0;
  let currentHref = "";

  function applyTheme(settings) {
    if (!epubRendition || !settings) return;
    epubRendition.themes.default({
      body: {
        color: `${settings.textColor} !important`,
        background: `${settings.backgroundColor} !important`,
        "font-family": `${settings.fontFamily} !important`,
        "font-size": `${settings.fontSize}px !important`,
        "line-height": `${settings.lineHeight} !important`,
        padding: `0 ${Math.min(settings.margins, 50)}px !important`,
      },
      "p, div, span, li, blockquote, dd, dt, section, article": {
        color: "inherit !important",
        "background-color": "transparent !important",
      },
      "h1, h2, h3, h4, h5, h6": {
        color: `color-mix(in srgb, ${settings.textColor} 78%, #d8a15d) !important`,
      },
      a: { color: "inherit !important" },
    });
  }

  function describeCfi(cfi, fallbackProgress = 0) {
    try {
      const parsed = new EpubCFI(cfi);
      const section = epubPublication.spine.get(parsed.spinePos);
      const items = flattenToc(epubPublication.navigation?.toc || []);
      const sectionHref = normalizeHref(section?.href);
      const item = items.find((candidate) => normalizeHref(candidate.href) === sectionHref);
      const progress = epubPublication.locations.length()
        ? epubPublication.locations.percentageFromCfi(cfi)
        : parsed.spinePos / Math.max(1, epubPublication.spine.length - 1);
      const tocLabel = item?.label?.trim() || "";
      return {
        label: tocLabel || `Around ${formatProgress(progress)}`,
        tocLabel,
        progress,
      };
    } catch {
      return {
        label: `Around ${formatProgress(fallbackProgress)}`,
        tocLabel: "",
        progress: fallbackProgress,
      };
    }
  }

  function updateFooterLocation(cfi, progress) {
    const { tocLabel } = cfi ? describeCfi(cfi, progress) : { tocLabel: "" };
    readerLocationText.textContent = tocLabel;
    readerLocation.hidden = !tocLabel;
    readerLocation.setAttribute("aria-label", tocLabel ? `Open Contents at ${tocLabel}` : "Open Contents");
  }

  function selectionContextFromRange(range, length = 180) {
    try {
      const root = range.commonAncestorContainer.ownerDocument.body || range.commonAncestorContainer.ownerDocument.documentElement;
      const before = range.cloneRange();
      before.selectNodeContents(root);
      before.setEnd(range.startContainer, range.startOffset);
      const after = range.cloneRange();
      after.selectNodeContents(root);
      after.setStart(range.endContainer, range.endOffset);
      return {
        prefix: before.toString().slice(-length),
        suffix: after.toString().slice(0, length),
      };
    } catch {
      return { prefix: "", suffix: "" };
    }
  }

  function captureSelection(cfiRange, contents) {
    const selection = contents.window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const quote = range.toString().trim();
    if (!quote) return;
    const frameRect = contents.window.frameElement?.getBoundingClientRect() || { left: 0, top: 0 };
    const rangeRect = range.getBoundingClientRect();
    const { label, progress } = describeCfi(cfiRange);
    onSelectionDraft({
      format: "epub",
      location: { cfi: cfiRange },
      quote,
      ...selectionContextFromRange(range),
      locationLabel: label,
      progress,
      selectionWindow: contents.window,
      rect: { left: frameRect.left + rangeRect.left, top: frameRect.top + rangeRect.top, width: rangeRect.width },
    });
  }

  function renderAnnotations(annotations, unavailableIds, settings) {
    if (!epubRendition) return;
    for (const rendered of renderedEpubAnnotations.values()) {
      epubRendition.annotations.remove(rendered.cfi, rendered.style);
    }
    renderedEpubAnnotations.clear();
    for (const annotation of annotations.filter((candidate) => !candidate.deleted && candidate.format === "epub")) {
      try {
        const activate = (event) => {
          event?.preventDefault();
          event?.stopPropagation();
          onAnnotationActivate?.(annotation.id);
        };
        epubRendition.annotations[annotation.style](
          annotation.location.cfi,
          { annotationId: annotation.id },
          activate,
          `moushroom-${annotation.style}`,
          annotation.style === "highlight"
            ? { fill: settings.textColor, "fill-opacity": "0.28", "mix-blend-mode": "normal" }
            : { stroke: settings.textColor, "stroke-opacity": "0.72", "mix-blend-mode": "normal" },
        );
        renderedEpubAnnotations.set(annotation.id, { cfi: annotation.location.cfi, style: annotation.style });
        unavailableIds.delete(annotation.id);
      } catch {
        unavailableIds.add(annotation.id);
      }
    }
  }

  function domTextSource(root) {
    const entries = [];
    let source = "";
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = source.length;
      source += node.data;
      entries.push({ node, start, end: source.length });
    }
    return { source, entries };
  }

  function domRangeAt(document_, entries, start, end) {
    const startEntry = entries.find((entry) => start >= entry.start && start < entry.end);
    const endEntry = entries.find((entry) => end > entry.start && end <= entry.end);
    if (!startEntry || !endEntry) return null;
    const range = document_.createRange();
    range.setStart(startEntry.node, start - startEntry.start);
    range.setEnd(endEntry.node, end - endEntry.start);
    return range;
  }

  async function findMatches(annotation) {
    if (!epubPublication) return [];
    const suggestions = [];
    let oldSpine = 0;
    try {
      oldSpine = new EpubCFI(annotation.location.cfi).spinePos;
    } catch {
      // Use the first section as fallback.
    }

    for (const section of epubPublication.spine.spineItems) {
      try {
        await section.load(epubPublication.load.bind(epubPublication));
        const root = section.document.body || section.document.documentElement;
        const indexed = domTextSource(root);
        const matches = findAnnotationMatches(indexed.source, { ...annotation, offset: 0 });
        for (const match of matches) {
          const range = domRangeAt(section.document, indexed.entries, match.start, match.end);
          if (!range) continue;
          const cfi = section.cfiFromRange(range);
          const { label, progress } = describeCfi(cfi);
          suggestions.push({
            format: "epub",
            location: { cfi },
            quote: indexed.source.slice(match.start, match.end),
            prefix: indexed.source.slice(Math.max(0, match.start - 180), match.start),
            suffix: indexed.source.slice(match.end, match.end + 180),
            locationLabel: label,
            progress,
            contextScore: match.contextScore,
            spineDistance: Math.abs(section.index - oldSpine),
          });
        }
      } finally {
        section.unload();
      }
    }
    return suggestions
      .sort((left, right) => right.contextScore - left.contextScore || left.spineDistance - right.spineDistance || left.progress - right.progress)
      .slice(0, 20);
  }

  function renderContents(container, makeButton, onSelect) {
    container.replaceChildren();
    const toc = epubPublication?.navigation?.toc || [];
    const activeTarget = normalizeHref(currentHref);

    const containsActive = (entry) => {
      if (entry.href && normalizeHref(entry.href) === activeTarget) return true;
      return Boolean(entry.subitems?.some(containsActive));
    };

    const appendEntries = (parentEl, entries) => {
      for (const entry of entries) {
        const label = entry.label?.trim() || "Section";
        if (entry.subitems?.length) {
          const group = document.createElement("details");
          const summary = document.createElement("summary");
          summary.textContent = label;
          const children = document.createElement("div");
          children.className = "toc-chapters";
          if (entry.href) {
            const start = makeButton("Start of section", "toc-link toc-start", () => onSelect(() => epubRendition?.display(entry.href)));
            if (normalizeHref(entry.href) === activeTarget) start.setAttribute("aria-current", "location");
            children.append(start);
          }
          appendEntries(children, entry.subitems);
          if (containsActive(entry)) group.open = true;
          group.append(summary, children);
          parentEl.append(group);
        } else {
          const link = makeButton(label, "toc-link", () => onSelect(() => epubRendition?.display(entry.href)));
          if (entry.href && normalizeHref(entry.href) === activeTarget) link.setAttribute("aria-current", "location");
          parentEl.append(link);
        }
      }
    };

    appendEntries(container, toc);
  }

  async function open(book, fileBlob, { settings, annotations, unavailableIds }) {
    openToken += 1;
    const myToken = openToken;

    epubPublication = ePub(await fileBlob.arrayBuffer());
    epubRendition = epubPublication.renderTo(epubReader, {
      width: "100%",
      height: "100%",
      flow: "paginated",
      spread: "none",
      allowScriptedContent: false,
    });
    applyTheme(settings);

    epubRendition.on("relocated", (location) => {
      currentHref = location.start?.href || "";
      let progress = location.start?.percentage;
      if (!Number.isFinite(progress) && location.start?.cfi && epubPublication.locations.length()) {
        progress = epubPublication.locations.percentageFromCfi(location.start.cfi);
      }
      const safeProgress = Number.isFinite(progress) ? progress : book.progress;
      onQueuePosition({ cfi: location.start?.cfi }, safeProgress);
      updateFooterLocation(location.start?.cfi, safeProgress);
    });
    epubRendition.on("selected", (cfiRange, contents) => captureSelection(cfiRange, contents));
    epubRendition.on("keyup", (event) => onKeyUp?.(event));
    epubRendition.on("click", () => onToggleChrome?.());
    epubRendition.on("mousemove", (event) => onRevealChrome?.(event));
    let touchStart;
    epubRendition.on("touchstart", (event) => { touchStart = event.changedTouches?.[0]; });
    epubRendition.on("touchend", (event) => onSwipe?.(touchStart, event.changedTouches?.[0]));

    await epubRendition.display(book.position?.cfi || undefined);
    if (myToken !== openToken || !epubRendition) return { hasContents: false };

    renderAnnotations(annotations, unavailableIds, settings);

    await epubPublication.ready;
    if (myToken !== openToken || !epubPublication) return { hasContents: false };

    const hasToc = Boolean(epubPublication.navigation?.toc?.length);
    onContentsReady?.(hasToc);

    const fileSize = book.fileSize || fileBlob.size || 0;
    const cached = await getEpubLocations(book.id).catch(() => null);
    if (myToken !== openToken || !epubPublication) return { hasContents: hasToc };

    if (cached && cached.fileSize === fileSize && cached.breakSize === 1600 && cached.locations) {
      epubPublication.locations.load(cached.locations);
      const cfi = epubRendition?.currentLocation()?.start?.cfi;
      if (cfi) {
        const progress = epubPublication.locations.percentageFromCfi(cfi);
        onQueuePosition({ cfi }, progress);
        updateFooterLocation(cfi, progress);
      }
    } else {
      epubPublication.locations.generate(1600).then(async () => {
        if (myToken !== openToken || !epubPublication) return;
        await saveEpubLocations({
          id: book.id,
          fileSize,
          breakSize: 1600,
          locations: epubPublication.locations.save(),
        }).catch(() => {});
        const cfi = epubRendition?.currentLocation()?.start?.cfi;
        if (cfi) {
          const progress = epubPublication.locations.percentageFromCfi(cfi);
          onQueuePosition({ cfi }, progress);
          updateFooterLocation(cfi, progress);
        }
      }).catch(() => {});
    }

    return { hasContents: hasToc };
  }

  async function validateAndDisplayAnnotation(annotation) {
    if (!epubPublication || !epubRendition) throw new Error("EPUB is not open");
    const range = await epubPublication.getRange(annotation.location.cfi);
    if (!range || normalizeAnnotationText(range.toString()) !== normalizeAnnotationText(annotation.quote)) {
      throw new Error("Location unavailable");
    }
    await epubRendition.display(annotation.location.cfi);
  }

  async function previewHighlight(cfi, settings) {
    if (!epubRendition) return;
    await epubRendition.display(cfi);
    epubRendition.annotations.highlight(
      cfi,
      {},
      null,
      "moushroom-preview",
      { fill: settings.textColor, "fill-opacity": "0.28", "mix-blend-mode": "normal" },
    );
  }

  function removePreviewHighlight(cfi) {
    if (cfi && epubRendition) epubRendition.annotations.remove(cfi, "highlight");
  }

  async function navigate(direction) {
    await (direction > 0 ? epubRendition?.next() : epubRendition?.prev());
  }

  function resize() {
    epubRendition?.resize();
  }

  function focus() {
    epubReader.querySelector("iframe")?.contentWindow?.focus();
  }

  function cleanup() {
    openToken += 1;
    if (epubRendition) epubRendition.destroy();
    if (epubPublication) epubPublication.destroy();
    epubRendition = undefined;
    epubPublication = undefined;
    renderedEpubAnnotations.clear();
    currentHref = "";
    epubReader.replaceChildren();
  }

  return {
    open,
    applyTheme,
    renderAnnotations,
    renderContents,
    hasContents() { return Boolean(epubPublication?.navigation?.toc?.length); },
    findMatches,
    validateAndDisplayAnnotation,
    previewHighlight,
    removePreviewHighlight,
    navigate,
    resize,
    focus,
    cleanup,
    get isActive() { return Boolean(epubRendition); },
  };
}
