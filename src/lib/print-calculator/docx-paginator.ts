import { renderAsync } from 'docx-preview';
import { toCanvas } from 'html-to-image';
import {
  inspectDocxOoxml,
  resolveEffectiveGeometry,
  type DocxOoxmlMetadata,
  type DocxSectionGeometry,
} from './docx-ooxml';
import type {
  DocxAccuracyLevel,
  DocxDiagnostics,
  DocxPaginationMethod,
  DocxPaperOverride,
} from './types';

export interface SlicedDocxPageInput {
  pageNumber: number;
  totalEstimatedPages: number;
  canvas: HTMLCanvasElement;
  widthPx: number;
  heightPx: number;
}

export interface SlicedDocxRunResult {
  metadata: DocxOoxmlMetadata;
  effectiveGeometry: DocxSectionGeometry;
  pageCount: number;
  paginationMethod: DocxPaginationMethod;
}

const MAX_GENERATED_PAGES = 300;
const PAGES_PER_RASTER_BAND = 6;
const SINGLE_PAGE_HEIGHT_TOLERANCE_PX = 14;
const BLANK_TAIL_INK_RATIO = 0.0005; // < 0.05% non-white pixels treated as empty trailing padding

function waitForImages(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll('img'));
  if (imgs.length === 0) return Promise.resolve();
  return Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete && img.naturalWidth > 0) {
            resolve();
            return;
          }
          const timer = setTimeout(resolve, 2500);
          const done = () => {
            clearTimeout(timer);
            resolve();
          };
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
        })
    )
  ).then(() => undefined);
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

function isCanvasVisuallyBlank(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width === 0 || canvas.height === 0) return true;
  const { data, width, height } = ctx.getImageData(0, 0, widthSafe(canvas.width), widthSafe(canvas.height));
  const totalPixels = width * height;
  if (totalPixels === 0) return true;

  let nonWhite = 0;
  // Sample every 2nd pixel for instant blank-tail check
  const stride = 8;
  const sampledTotal = Math.max(1, Math.floor(data.length / stride));
  for (let i = 0; i < data.length; i += stride) {
    const a = data[i + 3];
    if (a < 20) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    if (r < 244 || g < 244 || b < 244) {
      nonWhite += 1;
      if (nonWhite / sampledTotal >= BLANK_TAIL_INK_RATIO) {
        return false;
      }
    }
  }
  return nonWhite / sampledTotal < BLANK_TAIL_INK_RATIO;
}

function widthSafe(n: number): number {
  return Math.max(1, Math.floor(n));
}

function buildPaperFrameStyles(
  geometry: DocxSectionGeometry,
  forcePaperSize: boolean
): string {
  const forcedSectionRules = forcePaperSize
    ? `
      section.docx {
        width: ${geometry.widthPx}px !important;
        min-height: ${geometry.heightPx}px !important;
        padding: ${geometry.marginsPx.top}px ${geometry.marginsPx.right}px ${geometry.marginsPx.bottom}px ${geometry.marginsPx.left}px !important;
      }
    `
    : '';

  return `
    .docx-wrapper {
      background: #FFFFFF !important;
      padding: 0 !important;
      margin: 0 !important;
      display: block !important;
    }
    .docx-wrapper > section.docx {
      box-shadow: none !important;
      margin: 0 !important;
      background: #FFFFFF !important;
      box-sizing: border-box !important;
      height: auto !important;
      max-height: none !important;
      overflow: visible !important;
    }
    section.docx, section.docx * {
      box-sizing: border-box;
    }
    section.docx img {
      max-width: 100%;
      height: auto;
    }
    section.docx table {
      max-width: 100%;
      border-collapse: collapse;
    }
    ${forcedSectionRules}
  `;
}

/**
 * Renders a DOCX strictly locked to the active physical paper width & margins,
 * slices every overflowing section cleanly into exact multiples of physical paper height
 * using safe raster bands, pads partial final slices onto full white paper frames,
 * trims trailing phantom blank slices, and hands each sliced page canvas to `onSlice`.
 */
export async function renderAndSliceDocxPages(params: {
  buffer: ArrayBuffer;
  paperOverride: DocxPaperOverride;
  maxAnalysisWidth: number;
  signal?: AbortSignal;
  onStage?: (stage: string) => void;
  onSlice: (slice: SlicedDocxPageInput) => Promise<void> | void;
}): Promise<SlicedDocxRunResult> {
  const { buffer, paperOverride, maxAnalysisWidth, signal, onStage, onSlice } = params;

  onStage?.('Membaca ukuran kertas asli, margin, & font dokumen Word...');
  const metadata = await inspectDocxOoxml(buffer);
  const effectiveGeometry = resolveEffectiveGeometry(
    metadata.primaryGeometry,
    paperOverride
  );
  const forcePaperSize = paperOverride !== 'auto';

  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-16000px';
  host.style.top = '0';
  host.style.width = `${Math.max(900, effectiveGeometry.widthPx + 80)}px`;
  host.style.background = '#FFFFFF';
  host.style.pointerEvents = 'none';
  host.style.zIndex = '-1';
  document.body.appendChild(host);

  const stageHost = document.createElement('div');
  stageHost.style.position = 'fixed';
  stageHost.style.left = '-16000px';
  stageHost.style.top = '0';
  stageHost.style.width = `${effectiveGeometry.widthPx + 80}px`;
  stageHost.style.background = '#FFFFFF';
  stageHost.style.pointerEvents = 'none';
  stageHost.style.zIndex = '-1';
  document.body.appendChild(stageHost);

  const cleanup = () => {
    host.remove();
    stageHost.remove();
  };

  try {
    if (signal?.aborted) {
      throw new Error('Analisis dibatalkan.');
    }

    onStage?.(
      `Merender dokumen sesuai lebar kertas ${effectiveGeometry.paperName} (${effectiveGeometry.widthMm}×${effectiveGeometry.heightMm} mm)...`
    );

    await renderAsync(buffer.slice(0), host, undefined, {
      className: 'docx',
      inWrapper: true,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreFonts: false,
      breakPages: true,
      // When user switches paper size away from original DOCX, ignore Word's stale soft breaks
      // so content reflows to the new paper width and slices cleanly by the new paper height.
      ignoreLastRenderedPageBreak: forcePaperSize,
      experimental: true,
      useBase64URL: true,
      renderHeaders: true,
      renderFooters: true,
      renderFootnotes: true,
      renderEndnotes: true,
    });

    const styleCss = buildPaperFrameStyles(effectiveGeometry, forcePaperSize);
    const styleEl = document.createElement('style');
    styleEl.textContent = styleCss;
    host.prepend(styleEl);

    // Clone all docx-preview styles into stageHost so banded viewport clones match 100%
    const generatedStyles = Array.from(host.querySelectorAll('style'));
    for (const s of generatedStyles) {
      stageHost.appendChild(s.cloneNode(true));
    }

    await waitForImages(host);
    await nextFrame();
    await nextFrame();

    const rawSections = Array.from(host.querySelectorAll('section.docx')) as HTMLElement[];
    if (rawSections.length === 0) {
      return {
        metadata,
        effectiveGeometry,
        pageCount: 0,
        paginationMethod: 'xml_fallback',
      };
    }

    // Measure every section's exact physical paper width, paper height, and total content height
    interface SectionPlan {
      el: HTMLElement;
      paperWidthPx: number;
      paperHeightPx: number;
      totalHeightPx: number;
      sliceCount: number;
    }

    const sectionPlans: SectionPlan[] = [];
    let totalEstimatedPages = 0;

    for (const rawSection of rawSections) {
      const computed = window.getComputedStyle(rawSection);
      const paperWidthPx = forcePaperSize
        ? effectiveGeometry.widthPx
        : Math.max(
            300,
            Math.round(parseFloat(computed.width) || effectiveGeometry.widthPx)
          );
      const paperHeightPx = forcePaperSize
        ? effectiveGeometry.heightPx
        : Math.max(
            380,
            Math.round(parseFloat(computed.minHeight) || effectiveGeometry.heightPx)
          );

      // Lock section width strictly to paperWidthPx before measuring vertical content height
      rawSection.style.width = `${paperWidthPx}px`;
      rawSection.style.minHeight = `${paperHeightPx}px`;
      rawSection.style.height = 'auto';
      rawSection.style.maxHeight = 'none';
      rawSection.style.overflow = 'visible';

      const totalHeightPx = Math.ceil(
        Math.max(
          rawSection.scrollHeight,
          rawSection.getBoundingClientRect().height,
          paperHeightPx
        )
      );

      const rawSlices =
        totalHeightPx <= paperHeightPx + SINGLE_PAGE_HEIGHT_TOLERANCE_PX
          ? 1
          : Math.ceil(totalHeightPx / paperHeightPx);

      const allowedSlices = Math.min(
        rawSlices,
        Math.max(0, MAX_GENERATED_PAGES - totalEstimatedPages)
      );
      if (allowedSlices <= 0) break;

      sectionPlans.push({
        el: rawSection,
        paperWidthPx,
        paperHeightPx,
        totalHeightPx,
        sliceCount: allowedSlices,
      });
      totalEstimatedPages += allowedSlices;
    }

    if (totalEstimatedPages === 0) {
      return {
        metadata,
        effectiveGeometry,
        pageCount: 0,
        paginationMethod: 'xml_fallback',
      };
    }

    let usedPaperHeightSlicing = false;
    let emittedPages = 0;

    for (const plan of sectionPlans) {
      if (signal?.aborted) {
        throw new Error('Analisis dibatalkan.');
      }

      const { el, paperWidthPx, paperHeightPx, totalHeightPx, sliceCount } = plan;
      const pixelRatio = Math.min(
        1.25,
        Math.max(0.65, maxAnalysisWidth / Math.max(1, paperWidthPx))
      );
      const pageOutW = Math.max(1, Math.round(paperWidthPx * pixelRatio));
      const pageOutH = Math.max(1, Math.round(paperHeightPx * pixelRatio));

      if (sliceCount === 1) {
        // Exact single-page frame at physical paper width × height
        const viewport = document.createElement('div');
        viewport.style.width = `${paperWidthPx}px`;
        viewport.style.height = `${paperHeightPx}px`;
        viewport.style.overflow = 'hidden';
        viewport.style.background = '#FFFFFF';
        viewport.style.position = 'relative';

        const clone = el.cloneNode(true) as HTMLElement;
        clone.style.width = `${paperWidthPx}px`;
        clone.style.minHeight = `${paperHeightPx}px`;
        clone.style.margin = '0';
        clone.style.boxShadow = 'none';
        viewport.appendChild(clone);
        stageHost.appendChild(viewport);
        await nextFrame();

        let captured: HTMLCanvasElement;
        try {
          captured = await toCanvas(viewport, {
            width: paperWidthPx,
            height: paperHeightPx,
            backgroundColor: '#FFFFFF',
            pixelRatio,
            skipFonts: true,
            cacheBust: false,
          });
        } finally {
          viewport.remove();
        }

        // Skip completely blank trailing sections in multi-section documents
        const isBlank =
          sectionPlans.length > 1 && emittedPages > 0 && isCanvasVisuallyBlank(captured);
        if (isBlank) {
          captured.width = 0;
          captured.height = 0;
          continue;
        }

        // Normalize into exact pageOutW × pageOutH canvas
        const pageCanvas = document.createElement('canvas');
        pageCanvas.width = pageOutW;
        pageCanvas.height = pageOutH;
        const pCtx = pageCanvas.getContext('2d', { willReadFrequently: true });
        if (pCtx) {
          pCtx.fillStyle = '#FFFFFF';
          pCtx.fillRect(0, 0, pageOutW, pageOutH);
          pCtx.drawImage(captured, 0, 0, pageOutW, pageOutH);
        }
        captured.width = 0;
        captured.height = 0;

        emittedPages += 1;
        await onSlice({
          pageNumber: emittedPages,
          totalEstimatedPages,
          canvas: pageCanvas,
          widthPx: paperWidthPx,
          heightPx: paperHeightPx,
        });
        pageCanvas.width = 0;
        pageCanvas.height = 0;
        continue;
      }

      // Multi-page section: Strict paper-height vertical slicing using safe raster bands
      usedPaperHeightSlicing = true;

      const bandViewport = document.createElement('div');
      bandViewport.style.width = `${paperWidthPx}px`;
      bandViewport.style.overflow = 'hidden';
      bandViewport.style.background = '#FFFFFF';
      bandViewport.style.position = 'relative';

      const sectionClone = el.cloneNode(true) as HTMLElement;
      sectionClone.style.width = `${paperWidthPx}px`;
      sectionClone.style.minHeight = `${totalHeightPx}px`;
      sectionClone.style.height = 'auto';
      sectionClone.style.margin = '0';
      sectionClone.style.boxShadow = 'none';
      sectionClone.style.position = 'relative';
      sectionClone.style.top = '0';
      sectionClone.style.left = '0';
      bandViewport.appendChild(sectionClone);
      stageHost.appendChild(bandViewport);

      try {
        for (
          let bandStart = 0;
          bandStart < sliceCount;
          bandStart += PAGES_PER_RASTER_BAND
        ) {
          if (signal?.aborted) {
            throw new Error('Analisis dibatalkan.');
          }

          const bandPages = Math.min(PAGES_PER_RASTER_BAND, sliceCount - bandStart);
          const isLastBandOfSection = bandStart + bandPages >= sliceCount;
          const bandStartY = bandStart * paperHeightPx;
          const remainingCssH = Math.max(1, totalHeightPx - bandStartY);
          const bandHeightCss = Math.min(bandPages * paperHeightPx, remainingCssH);

          bandViewport.style.height = `${bandHeightCss}px`;
          sectionClone.style.transform = `translateY(-${bandStartY}px)`;
          await nextFrame();

          const bandCanvas = await toCanvas(bandViewport, {
            width: paperWidthPx,
            height: bandHeightCss,
            backgroundColor: '#FFFFFF',
            pixelRatio,
            skipFonts: true,
            cacheBust: false,
          });

          // Slice this band into exact pageOutW × pageOutH frames
          const bandSlices: HTMLCanvasElement[] = [];
          for (let j = 0; j < bandPages; j += 1) {
            const sy = Math.round(j * paperHeightPx * pixelRatio);
            const availH = Math.max(0, Math.min(pageOutH, bandCanvas.height - sy));

            const sliceCanvas = document.createElement('canvas');
            sliceCanvas.width = pageOutW;
            sliceCanvas.height = pageOutH;
            const sCtx = sliceCanvas.getContext('2d', { willReadFrequently: true });
            if (sCtx) {
              // Pad partial last slice with pure white paper background so color % is true to paper area
              sCtx.fillStyle = '#FFFFFF';
              sCtx.fillRect(0, 0, pageOutW, pageOutH);
              if (availH > 0) {
                sCtx.drawImage(
                  bandCanvas,
                  0,
                  sy,
                  bandCanvas.width,
                  availH,
                  0,
                  0,
                  pageOutW,
                  availH
                );
              }
            }
            bandSlices.push(sliceCanvas);
          }

          // Free raster band immediately
          bandCanvas.width = 0;
          bandCanvas.height = 0;

          // Trim trailing blank padding slices at the very end of the section
          if (isLastBandOfSection) {
            while (
              bandSlices.length > 0 &&
              emittedPages + bandSlices.length > 1 &&
              isCanvasVisuallyBlank(bandSlices[bandSlices.length - 1])
            ) {
              const dropped = bandSlices.pop();
              if (dropped) {
                dropped.width = 0;
                dropped.height = 0;
              }
            }
          }

          for (const sliceCanvas of bandSlices) {
            if (signal?.aborted) {
              sliceCanvas.width = 0;
              sliceCanvas.height = 0;
              throw new Error('Analisis dibatalkan.');
            }
            emittedPages += 1;
            await onSlice({
              pageNumber: emittedPages,
              totalEstimatedPages,
              canvas: sliceCanvas,
              widthPx: paperWidthPx,
              heightPx: paperHeightPx,
            });
            sliceCanvas.width = 0;
            sliceCanvas.height = 0;
          }
        }
      } finally {
        bandViewport.remove();
      }
    }

    const paginationMethod: DocxPaginationMethod =
      usedPaperHeightSlicing || forcePaperSize ? 'paper_height_slice' : 'word_breaks';

    return {
      metadata,
      effectiveGeometry,
      pageCount: emittedPages,
      paginationMethod,
    };
  } finally {
    cleanup();
  }
}

export function buildDocxDiagnostics(params: {
  metadata: DocxOoxmlMetadata;
  effectiveGeometry: DocxSectionGeometry;
  detectedPages: number;
  paginationMethod: DocxPaginationMethod;
  paperOverride: DocxPaperOverride;
}): DocxDiagnostics {
  const { metadata, effectiveGeometry, detectedPages, paginationMethod, paperOverride } =
    params;
  const wordPages = metadata.wordReportedPages;
  const missingFonts = metadata.missingFonts;
  const dimLabel = `${effectiveGeometry.paperName} ${effectiveGeometry.widthMm}×${effectiveGeometry.heightMm} mm`;

  let accuracyLevel: DocxAccuracyLevel = 'good';
  let accuracySummary = '';

  if (paginationMethod === 'xml_fallback') {
    accuracyLevel = 'verify';
    accuracySummary = `Estimasi struktur XML (${detectedPages} hal.). Periksa pratinjau & sesuaikan bila perlu.`;
  } else if (paperOverride !== 'auto') {
    accuracyLevel = missingFonts.length >= 2 ? 'verify' : 'good';
    accuracySummary = `Dipotong presisi per tinggi kertas ${dimLabel} (${detectedPages} hal.)`;
  } else if (wordPages !== null) {
    const diff = Math.abs(detectedPages - wordPages);
    if (diff === 0 && missingFonts.length === 0) {
      accuracyLevel = 'high';
      accuracySummary = `Cocok dengan metadata Word (${wordPages} hal. · ${dimLabel})`;
    } else if (diff === 0) {
      accuracyLevel = 'high';
      accuracySummary = `Cocok dengan metadata Word (${wordPages} hal. · ${dimLabel}), ada substitusi font`;
    } else if (diff === 1 && detectedPages >= 4) {
      accuracyLevel = 'good';
      accuracySummary = `Terbagi ${detectedPages} hal. berdasar tinggi kertas ${dimLabel} (info Word ${wordPages} hal.)`;
    } else {
      accuracyLevel = 'verify';
      accuracySummary = `Terbagi ${detectedPages} hal. berdasar tinggi kertas ${dimLabel}, info Word mencatat ${wordPages} hal.`;
    }
  } else if (paginationMethod === 'word_breaks' && missingFonts.length === 0) {
    accuracyLevel = 'high';
    accuracySummary = `Mengikuti ukuran kertas asli ${dimLabel} (${detectedPages} hal.)`;
  } else if (missingFonts.length >= 2) {
    accuracyLevel = 'verify';
    accuracySummary = `Terbagi ${detectedPages} hal. berdasar tinggi kertas ${dimLabel} · Beberapa font disubstitusi browser`;
  } else {
    accuracyLevel = 'good';
    accuracySummary = `Terbagi ${detectedPages} hal. sesuai dimensi kertas ${dimLabel}`;
  }

  return {
    detectedPaperName: metadata.primaryGeometry.paperName,
    appliedPaperName: effectiveGeometry.paperName,
    widthMm: effectiveGeometry.widthMm,
    heightMm: effectiveGeometry.heightMm,
    orientation: effectiveGeometry.orientation,
    marginsMm: effectiveGeometry.marginsMm,
    wordReportedPages: wordPages,
    detectedPages,
    hasWordRenderedBreaks: metadata.hasWordRenderedBreaks,
    explicitBreakCount: metadata.explicitBreakCount,
    paginationMethod,
    accuracyLevel,
    accuracySummary,
    usedFonts: metadata.usedFonts,
    missingFonts,
    sourceApplication: metadata.sourceApplication,
  };
}
