import * as pdfjsLib from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

export function createPdfReader({
  pdfReader,
  pdfPageWrap,
  pdfCanvas,
  pdfTextLayer,
  pdfPageInput,
  pdfPageCountEl,
  pdfZoomLabelEl,
  pdfBrightnessEl,
  pdfNightEl,
  pdfNightWarningEl,
  readerLocation,
  readerLocationText,
  formatProgress,
  onProgress,
  onQueuePosition,
  onOutlinesReady,
}) {
  let pdfDocument;
  let pdfRenderTask;
  let pdfTextLayerTask;
  let pdfRenderSequence = 0;
  let pdfOutlines = [];
  let flatOutlines = [];
  let currentPageNumber = 1;
  let lastContainerWidth = 0;
  let resizeTimer;

  function applyFilters(settings) {
    if (!settings) return;
    const filters = [`brightness(${settings.pdfBrightness}%)`];
    if (settings.pdfNight) filters.push("invert(1) hue-rotate(180deg)");
    pdfCanvas.style.filter = filters.join(" ");
    pdfNightWarningEl.hidden = !settings.pdfNight;
  }

  function updateZoomLabel(settings) {
    pdfZoomLabelEl.textContent = `${Math.round(settings.pdfZoom * 100)}%`;
  }

  async function resolveDestPage(dest) {
    if (!dest || !pdfDocument) return null;
    try {
      const explicitDest = typeof dest === "string" ? await pdfDocument.getDestination(dest) : dest;
      if (!Array.isArray(explicitDest) || !explicitDest.length) return null;
      const target = explicitDest[0];
      if (typeof target === "number") return target + 1;
      if (target && typeof target === "object") {
        const index = await pdfDocument.getPageIndex(target);
        return index + 1;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function resolveOutlineItems(items, outFlat = []) {
    const resolved = [];
    for (const item of items || []) {
      const page = await resolveDestPage(item.dest);
      const entry = {
        title: item.title?.trim() || "Section",
        page,
        items: [],
      };
      outFlat.push(entry);
      if (item.items?.length) {
        entry.items = await resolveOutlineItems(item.items, outFlat);
      }
      if (entry.page || entry.items.length) resolved.push(entry);
    }
    return resolved;
  }

  function activeOutlineForPage(pageNumber) {
    let active = null;
    for (const item of flatOutlines) {
      if (Number.isFinite(item.page) && item.page <= pageNumber) active = item;
    }
    return active;
  }

  function updateFooterLocation(pageNumber) {
    const active = activeOutlineForPage(pageNumber);
    const label = active?.title || "";
    readerLocationText.textContent = label;
    readerLocation.hidden = !label;
    readerLocation.setAttribute("aria-label", label ? `Open Contents at ${label}` : "Open Contents");
  }

  async function loadOutlines(sequenceSnapshot) {
    if (!pdfDocument) return;
    try {
      const raw = await pdfDocument.getOutline();
      if (!pdfDocument || sequenceSnapshot !== pdfRenderSequence) return;
      const flat = [];
      const tree = raw?.length ? await resolveOutlineItems(raw, flat) : [];
      if (!pdfDocument || sequenceSnapshot !== pdfRenderSequence) return;
      pdfOutlines = tree;
      flatOutlines = flat;
      onOutlinesReady?.(pdfOutlines.length > 0);
      updateFooterLocation(currentPageNumber);
    } catch {
      pdfOutlines = [];
      flatOutlines = [];
      onOutlinesReady?.(false);
    }
  }

  async function renderPage(pageNumber, settings) {
    if (!pdfDocument) return;
    const sequence = ++pdfRenderSequence;
    if (pdfRenderTask) pdfRenderTask.cancel();
    if (pdfTextLayerTask) pdfTextLayerTask.cancel();

    const targetPage = Math.min(pdfDocument.numPages, Math.max(1, Number(pageNumber) || 1));
    const page = await pdfDocument.getPage(targetPage);
    if (sequence !== pdfRenderSequence) return;

    lastContainerWidth = pdfReader.clientWidth;
    const available = Math.max(260, lastContainerWidth - 32);
    const base = page.getViewport({ scale: 1 });
    const fitScale = Math.min(available / base.width, 1.5);
    const scale = fitScale * settings.pdfZoom;
    const viewport = page.getViewport({ scale });
    const pixelRatio = Math.min(devicePixelRatio || 1, 2);

    pdfCanvas.width = Math.floor(viewport.width * pixelRatio);
    pdfCanvas.height = Math.floor(viewport.height * pixelRatio);
    pdfCanvas.style.width = `${Math.floor(viewport.width)}px`;
    pdfCanvas.style.height = `${Math.floor(viewport.height)}px`;
    pdfPageWrap.style.setProperty("--total-scale-factor", String(scale));
    pdfPageWrap.style.setProperty("--scale-round-x", "1px");
    pdfPageWrap.style.setProperty("--scale-round-y", "1px");
    pdfTextLayer.replaceChildren();

    const context = pdfCanvas.getContext("2d", { alpha: false });
    pdfRenderTask = page.render({
      canvasContext: context,
      viewport,
      transform: pixelRatio === 1 ? null : [pixelRatio, 0, 0, pixelRatio, 0, 0],
    });
    try {
      await pdfRenderTask.promise;
    } catch (error) {
      if (error?.name !== "RenderingCancelledException") throw error;
      return;
    }
    if (sequence !== pdfRenderSequence) return;

    const textLayer = new pdfjsLib.TextLayer({
      textContentSource: page.streamTextContent(),
      container: pdfTextLayer,
      viewport,
    });
    pdfTextLayerTask = textLayer;
    try {
      await textLayer.render();
    } catch (error) {
      if (error?.name !== "AbortException" && error?.name !== "RenderingCancelledException") {
        // Text selection enhancement is best-effort if a malformed PDF text stream fails.
      }
    }
    if (sequence !== pdfRenderSequence) return;

    currentPageNumber = targetPage;
    pdfPageInput.value = targetPage;
    pdfReader.scrollTo({ top: 0, left: 0 });
    const progress = pdfDocument.numPages > 1 ? (targetPage - 1) / (pdfDocument.numPages - 1) : 1;
    onQueuePosition({ page: targetPage }, progress);
    onProgress(progress, `Page ${targetPage} of ${pdfDocument.numPages} · ${formatProgress(progress)}`);
    updateFooterLocation(targetPage);
  }

  async function open(book, fileBlob, settings) {
    const data = new Uint8Array(await fileBlob.arrayBuffer());
    pdfDocument = await pdfjsLib.getDocument({
      data,
      cMapUrl: `${import.meta.env.BASE_URL}pdfjs/cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${import.meta.env.BASE_URL}pdfjs/standard_fonts/`,
    }).promise;
    const page = Math.min(Math.max(1, book.position?.page || 1), pdfDocument.numPages);
    currentPageNumber = page;
    pdfPageInput.max = pdfDocument.numPages;
    pdfPageCountEl.textContent = `/ ${pdfDocument.numPages}`;
    pdfBrightnessEl.value = settings.pdfBrightness;
    pdfNightEl.checked = settings.pdfNight;
    updateZoomLabel(settings);
    applyFilters(settings);
    const seqSnapshot = pdfRenderSequence;
    loadOutlines(seqSnapshot + 1);
    await renderPage(page, settings);
  }

  function renderContents(container, makeButton, onSelect, settings) {
    container.replaceChildren();
    const active = activeOutlineForPage(currentPageNumber);

    const containsActive = (entry) => entry === active || Boolean(entry.items?.some(containsActive));

    const appendItems = (parentEl, items) => {
      for (const item of items) {
        if (item.items?.length) {
          const group = document.createElement("details");
          const summary = document.createElement("summary");
          summary.textContent = item.title;
          const children = document.createElement("div");
          children.className = "toc-chapters";
          if (item.page) {
            const start = makeButton(`Page ${item.page}`, "toc-link toc-start", () => onSelect(() => renderPage(item.page, settings)));
            if (item === active) start.setAttribute("aria-current", "location");
            children.append(start);
          }
          appendItems(children, item.items);
          if (containsActive(item)) group.open = true;
          group.append(summary, children);
          parentEl.append(group);
        } else if (item.page) {
          const link = makeButton(item.title, "toc-link", () => onSelect(() => renderPage(item.page, settings)));
          if (item === active) link.setAttribute("aria-current", "location");
          parentEl.append(link);
        }
      }
    };

    appendItems(container, pdfOutlines);
  }

  async function navigate(direction, settings) {
    if (!pdfDocument) return;
    const target = Math.min(pdfDocument.numPages, Math.max(1, currentPageNumber + direction));
    await renderPage(target, settings);
  }

  function handleResize(settings) {
    if (!pdfDocument) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!pdfDocument) return;
      if (Math.abs(pdfReader.clientWidth - lastContainerWidth) <= 1) return;
      renderPage(currentPageNumber, settings).catch(() => {});
    }, 180);
  }

  async function cleanup() {
    clearTimeout(resizeTimer);
    pdfRenderSequence += 1;
    if (pdfRenderTask) pdfRenderTask.cancel();
    if (pdfTextLayerTask) pdfTextLayerTask.cancel();
    if (pdfDocument) await pdfDocument.destroy();
    pdfRenderTask = undefined;
    pdfTextLayerTask = undefined;
    pdfDocument = undefined;
    pdfOutlines = [];
    flatOutlines = [];
    currentPageNumber = 1;
    lastContainerWidth = 0;
    pdfTextLayer.replaceChildren();
    pdfPageWrap.style.removeProperty("--total-scale-factor");
    pdfCanvas.style.removeProperty("filter");
  }

  return {
    open,
    renderPage,
    applyFilters,
    updateZoomLabel,
    renderContents,
    hasContents() { return pdfOutlines.length > 0; },
    navigate,
    handleResize,
    cleanup,
    get currentPage() { return currentPageNumber; },
    get numPages() { return pdfDocument?.numPages || 1; },
    get isActive() { return Boolean(pdfDocument); },
  };
}
