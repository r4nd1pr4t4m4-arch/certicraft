import {
  Canvas,
  StaticCanvas,
  Textbox,
  Rect,
  Ellipse,
  Line,
  FabricImage,
  Group,
  FabricObject,
} from 'fabric';
import QRCode from 'qrcode';
import type {
  ImageElement,
  PageBackground,
  PageSchema,
  PaperConfig,
  QrElement,
  ShapeElement,
  TableElement,
  TextElement,
} from '@/src/types/template';
import { interpolateString, normalizeVariableKey } from '@/src/lib/variables/parser';
import {
  formatTranscriptNumber,
  parseTranscriptRows,
  SAMPLE_TRANSCRIPT_INPUT,
} from '@/src/lib/canvas/transcript-parser';
import { ptToLogicalPx } from './coordinate-math';
import { frameSvgToDataUrl } from '@/src/lib/frames/built-in-frames';
import { ornamentSvgToDataUrl } from '@/src/lib/frames/ornaments';

export interface RenderContextData {
  values: Record<string, string>;
  preservePlaceholders: boolean; // true in Design tab, false in Data Preview & Export
  assetUrls: Record<string, string>; // assetId -> objectURL
  dynamicPhotoUrls: Record<string, string>; // variableKey -> objectURL
  paper: PaperConfig;
  interactive: boolean;
}

/**
 * Mengkompilasi TextElement (Mixed-Style RichTextRun[] + {{tag}}) ke Fabric Textbox
 * dengan peta gaya per-karakter serta algoritma Binary Search Auto-Shrink (batas bawah 6 pt).
 */
export function buildFabricTextElement(
  el: TextElement,
  ctx: RenderContextData
): Textbox {
  const interpolatedRuns = el.runs.map((run) => ({
    ...run,
    text: interpolateString(run.text, ctx.values, ctx.preservePlaceholders).replace(/\r\n?/g, '\n'),
  }));

  const fullText = interpolatedRuns.map((r) => r.text).join('') || ' ';
  const baseFontSize = el.runs[0]?.fontSize ?? 24;
  const minPx = Math.max(6, ptToLogicalPx(el.minFontSizePt || 6, ctx.paper));

  const buildStylesMap = (scaleFactor: number): Record<number, Record<number, Record<string, unknown>>> => {
    const styles: Record<number, Record<number, Record<string, unknown>>> = {};
    let lineIdx = 0;
    let charIdx = 0;

    for (const run of interpolatedRuns) {
      const scaledSize = Math.max(minPx, (run.fontSize ?? baseFontSize) * scaleFactor);
      for (let i = 0; i < run.text.length; i++) {
        const ch = run.text[i];
        if (ch === '\n') {
          lineIdx++;
          charIdx = 0;
          continue;
        }
        if (!styles[lineIdx]) styles[lineIdx] = {};
        styles[lineIdx][charIdx] = {
          fontWeight: run.bold ? 'bold' : 'normal',
          fontStyle: run.italic ? 'italic' : 'normal',
          underline: Boolean(run.underline),
          fill: run.color ?? '#0F172A',
          fontSize: scaledSize,
        };
        charIdx++;
      }
    }
    return styles;
  };

  const makeTextbox = (scaleFactor: number): Textbox => {
    const tb = new Textbox(fullText, {
      left: el.x,
      top: el.y,
      originX: 'left',
      originY: 'top',
      width: el.width,
      fontFamily: el.fontFamily || 'Plus Jakarta Sans',
      fontSize: Math.max(minPx, baseFontSize * scaleFactor),
      textAlign: el.textAlign,
      lineHeight: el.lineHeight || 1.3,
      charSpacing: el.letterSpacing || 0,
      angle: el.rotation || 0,
      opacity: el.opacity ?? 1,
      styles: buildStylesMap(scaleFactor),
      splitByGrapheme: false,
      editable: false,
    });
    tb.initDimensions();
    return tb;
  };

  let tb = makeTextbox(1);

  if (el.overflow === 'shrink' && el.height > 10) {
    // Check if rendered text exceeds target bounding box height
    if ((tb.height ?? 0) > el.height + 2) {
      const maxRunSize = Math.max(...interpolatedRuns.map((r) => r.fontSize ?? baseFontSize), baseFontSize);
      const minScale = Math.min(1, minPx / Math.max(1, maxRunSize));
      let low = minScale;
      let high = 1.0;
      let bestScale = minScale;

      for (let iter = 0; iter < 10; iter++) {
        const mid = (low + high) / 2;
        const candidate = makeTextbox(mid);
        if ((candidate.height ?? 0) <= el.height + 1) {
          bestScale = mid;
          low = mid;
        } else {
          high = mid;
        }
      }
      tb = makeTextbox(bestScale);
    }
  }

  return tb;
}

/**
 * Memuat HTMLImageElement dari URL (objectURL atau dataURL).
 */
export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Gagal memuat gambar: ${src.slice(0, 64)}`));
    img.src = src;
  });
}

/**
 * Membangun elemen Gambar (Statis & Foto Dinamis) dengan Auto-Crop tengah,
 * bentuk bingkai (3x4, square, circle, free), serta perilaku foto kosong (outline / hide).
 */
export async function buildFabricImageElement(
  el: ImageElement,
  ctx: RenderContextData
): Promise<FabricObject | null> {
  const srcUrl =
    el.mode === 'static'
      ? (el.assetId ? ctx.assetUrls[el.assetId] : undefined)
      : (el.variableKey ? ctx.dynamicPhotoUrls[el.variableKey] : undefined);

  const w = Math.max(20, el.width);
  const h = Math.max(20, el.height);

  if (!srcUrl) {
    // Saat mode export/pratinjau dan perilaku kosong = sembunyikan
    if (!ctx.interactive && !ctx.preservePlaceholders && el.emptyBehavior === 'hide') {
      return null;
    }

    const strokeColor = el.borderColor || '#64748B';
    const strokeW = Math.max(1.5, el.borderWidth || 2);
    const items: FabricObject[] = [];

    if (el.frameShape === 'circle') {
      items.push(
        new Ellipse({
          left: 0,
          top: 0,
          originX: 'left',
          originY: 'top',
          rx: w / 2,
          ry: h / 2,
          fill: ctx.preservePlaceholders ? 'rgba(148,163,184,0.12)' : 'transparent',
          stroke: strokeColor,
          strokeWidth: strokeW,
          strokeDashArray: ctx.preservePlaceholders ? [6, 4] : undefined,
        })
      );
    } else {
      items.push(
        new Rect({
          left: 0,
          top: 0,
          originX: 'left',
          originY: 'top',
          width: w,
          height: h,
          fill: ctx.preservePlaceholders ? 'rgba(148,163,184,0.12)' : 'transparent',
          stroke: strokeColor,
          strokeWidth: strokeW,
          strokeDashArray: ctx.preservePlaceholders ? [6, 4] : undefined,
        })
      );
    }

    if (ctx.preservePlaceholders || ctx.interactive) {
      const label =
        el.mode === 'dynamic'
          ? `{{${el.variableKey || 'foto'}}}`
          : 'Pilih Gambar';
      items.push(
        new Textbox(label, {
          left: 8,
          top: h / 2 - 12,
          originX: 'left',
          originY: 'top',
          width: Math.max(16, w - 16),
          fontSize: Math.max(11, Math.min(16, Math.round(w * 0.1))),
          fontFamily: 'Plus Jakarta Sans',
          fill: '#475569',
          textAlign: 'center',
        })
      );
    }

    return new Group(items, {
      left: el.x,
      top: el.y,
      originX: 'left',
      originY: 'top',
      angle: el.rotation || 0,
      opacity: el.opacity ?? 1,
    });
  }

  // Render cropped image via offscreen canvas (center auto-crop + frame mask)
  try {
    const htmlImg = await loadHtmlImage(srcUrl);
    const scaleFactor = ctx.interactive ? 2 : 3;
    const cw = Math.round(w * scaleFactor);
    const ch = Math.round(h * scaleFactor);

    const off = document.createElement('canvas');
    off.width = cw;
    off.height = ch;
    const octx = off.getContext('2d');
    if (octx) {
      octx.save();
      if (el.frameShape === 'circle') {
        octx.beginPath();
        octx.ellipse(cw / 2, ch / 2, cw / 2, ch / 2, 0, 0, Math.PI * 2);
        octx.closePath();
        octx.clip();
      }

      // Auto-crop center (object-fit: cover)
      const imgRatio = htmlImg.naturalWidth / Math.max(1, htmlImg.naturalHeight);
      const boxRatio = cw / Math.max(1, ch);
      let sx = 0;
      let sy = 0;
      let sw = htmlImg.naturalWidth;
      let sh = htmlImg.naturalHeight;

      if (imgRatio > boxRatio) {
        sw = htmlImg.naturalHeight * boxRatio;
        sx = (htmlImg.naturalWidth - sw) / 2;
      } else {
        sh = htmlImg.naturalWidth / boxRatio;
        sy = (htmlImg.naturalHeight - sh) / 2;
      }

      octx.drawImage(htmlImg, sx, sy, sw, sh, 0, 0, cw, ch);
      octx.restore();

      if (el.borderWidth > 0) {
        octx.strokeStyle = el.borderColor || '#0F172A';
        octx.lineWidth = el.borderWidth * scaleFactor;
        if (el.frameShape === 'circle') {
          octx.beginPath();
          octx.ellipse(
            cw / 2,
            ch / 2,
            cw / 2 - (el.borderWidth * scaleFactor) / 2,
            ch / 2 - (el.borderWidth * scaleFactor) / 2,
            0,
            0,
            Math.PI * 2
          );
          octx.stroke();
        } else {
          const inset = (el.borderWidth * scaleFactor) / 2;
          octx.strokeRect(inset, inset, cw - inset * 2, ch - inset * 2);
        }
      }
    }

    return new FabricImage(off, {
      left: el.x,
      top: el.y,
      originX: 'left',
      originY: 'top',
      scaleX: w / cw,
      scaleY: h / ch,
      angle: el.rotation || 0,
      opacity: el.opacity ?? 1,
    });
  } catch {
    return null;
  }
}

/**
 * Merender elemen QR Code bervariabel dengan warna QR & latar putih/transparan.
 */
export async function buildFabricQrElement(
  el: QrElement,
  ctx: RenderContextData
): Promise<FabricObject | null> {
  const content =
    interpolateString(el.content, ctx.values, ctx.preservePlaceholders).trim() ||
    'https://certicraft.id';

  const qrSize = Math.max(256, Math.round(Math.max(el.width, el.height) * 3));
  const darkColor = /^#[0-9a-fA-F]{3,8}$/.test(el.fgColor || '') ? el.fgColor : '#0F172A';
  const lightColor =
    el.bgColor === 'transparent'
      ? '#00000000'
      : /^#[0-9a-fA-F]{3,8}$/.test(el.bgColor || '')
      ? el.bgColor
      : '#FFFFFF';

  try {
    const dataUrl = await QRCode.toDataURL(content, {
      width: qrSize,
      margin: 1,
      color: {
        dark: darkColor,
        light: lightColor,
      },
    });

    const htmlImg = await loadHtmlImage(dataUrl);
    return new FabricImage(htmlImg, {
      left: el.x,
      top: el.y,
      originX: 'left',
      originY: 'top',
      scaleX: el.width / htmlImg.naturalWidth,
      scaleY: el.height / htmlImg.naturalHeight,
      angle: el.rotation || 0,
      opacity: el.opacity ?? 1,
    });
  } catch {
    return null;
  }
}

/**
 * Merender elemen Tabel struktur tetap (baris/kolom tetap, lebar kolom proporsional,
 * warna header & border, {{variabel}} per sel, pilihan overflow Shrink atau Wrap).
 */
export function buildFabricTableElement(
  el: TableElement,
  ctx: RenderContextData
): Group {
  const objects: FabricObject[] = [];
  const cols = Math.max(1, el.cols);

  const isTranscript = el.dynamicMode === 'transcript' && Boolean(el.dataKey);
  let effectiveCells: string[][] = el.cells;
  let totalRowIndex = -1;

  if (isTranscript) {
    const headerRow = el.hasHeader
      ? el.cells[0] ?? Array.from({ length: cols }, (_, i) => `Kolom ${i + 1}`)
      : null;
    const key = normalizeVariableKey(el.dataKey || '');
    const rawVal = ctx.values[key] ?? '';
    const sourceText =
      rawVal.trim() || (ctx.preservePlaceholders ? SAMPLE_TRANSCRIPT_INPUT : '');
    const parsed = parseTranscriptRows(sourceText, cols, {
      showTotalRow: el.showTotalRow,
      totalColIndex: el.totalColIndex,
    });
    const bodyRows = parsed.rows.length > 0 ? parsed.rows : ctx.preservePlaceholders ? [] : [];
    const assembled: string[][] = [];
    if (headerRow) assembled.push(headerRow);
    assembled.push(...bodyRows);

    if (el.showTotalRow && bodyRows.length > 0) {
      const totalCol = Math.max(0, Math.min(cols - 1, el.totalColIndex ?? Math.min(1, cols - 1)));
      const labelIdx = totalCol > 0 ? 0 : Math.min(1, cols - 1);
      const tRow = Array.from({ length: cols }, () => '');
      tRow[labelIdx] = el.totalLabel?.trim() || 'Total JP';
      tRow[totalCol] = parsed.hasNumericTotal ? formatTranscriptNumber(parsed.totalSum) : '0';
      totalRowIndex = assembled.length;
      assembled.push(tRow);
    }

    effectiveCells = assembled.length > 0 ? assembled : el.cells;
  }

  const rows = Math.max(1, isTranscript ? effectiveCells.length : el.rows);

  const weights =
    el.colWidths.length === cols
      ? el.colWidths
      : Array.from({ length: cols }, () => 1 / cols);
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  const colPixelWidths = weights.map((w) => (w / totalWeight) * el.width);
  const rowHeight = el.height / rows;
  const padX = 10;
  const padY = 6;
  const minPx = Math.max(7, ptToLogicalPx(6, ctx.paper));

  for (let r = 0; r < rows; r++) {
    const isHeader = el.hasHeader && r === 0;
    const isTotalRow = totalRowIndex !== -1 && r === totalRowIndex;
    let curX = 0;
    const curY = r * rowHeight;

    for (let c = 0; c < cols; c++) {
      const cw = colPixelWidths[c];
      const cellFill = isHeader
        ? el.headerBg
        : isTotalRow
        ? '#F1F5F9'
        : el.bodyBg || '#FFFFFF';
      const cellTextColor = isHeader ? el.headerTextColor : el.textColor;

      objects.push(
        new Rect({
          left: curX,
          top: curY,
          originX: 'left',
          originY: 'top',
          width: cw,
          height: rowHeight,
          fill: cellFill,
          stroke: el.borderColor || '#CBD5E1',
          strokeWidth: el.borderWidth ?? 1,
        })
      );

      const rawText = effectiveCells[r]?.[c] ?? '';
      const cellText = interpolateString(rawText, ctx.values, ctx.preservePlaceholders);

      if (cellText) {
        let fontSize = el.fontSize || 15;
        const innerW = Math.max(12, cw - padX * 2);
        const innerH = Math.max(12, rowHeight - padY * 2);

        const makeCellTb = (fs: number) => {
          const tb = new Textbox(cellText, {
            left: curX + padX,
            top: curY + padY,
            originX: 'left',
            originY: 'top',
            width: innerW,
            fontFamily: el.fontFamily || 'Plus Jakarta Sans',
            fontSize: fs,
            fontWeight: isHeader || isTotalRow ? 'bold' : 'normal',
            fill: cellTextColor || '#1E293B',
            textAlign: isHeader ? 'center' : el.textAlign,
            lineHeight: 1.25,
          });
          tb.initDimensions();
          return tb;
        };

        let tb = makeCellTb(fontSize);

        if (el.cellOverflow === 'shrink' && (tb.height ?? 0) > innerH) {
          let low = minPx;
          let high = fontSize;
          let best = minPx;
          for (let i = 0; i < 8; i++) {
            const mid = (low + high) / 2;
            const cand = makeCellTb(mid);
            if ((cand.height ?? 0) <= innerH) {
              best = mid;
              low = mid;
            } else {
              high = mid;
            }
          }
          fontSize = best;
          tb = makeCellTb(fontSize);
        }

        // Vertically center text inside cell, and clip if height exceeds cell box
        const tbHeight = tb.height ?? innerH;
        const vOffset = Math.max(0, (innerH - tbHeight) / 2);
        tb.set({ top: curY + padY + vOffset });
        if (tbHeight > innerH + 1) {
          tb.clipPath = new Rect({
            originX: 'center',
            originY: 'center',
            left: 0,
            top: -tbHeight / 2 + innerH / 2,
            width: innerW + 2,
            height: innerH + 1,
          });
        }
        objects.push(tb);
      }

      curX += cw;
    }
  }

  return new Group(objects, {
    left: el.x,
    top: el.y,
    originX: 'left',
    originY: 'top',
    angle: el.rotation || 0,
    opacity: el.opacity ?? 1,
  });
}

/**
 * Merender Bentuk Dasar (Garis, Persegi bersudut melengkung, Lingkaran) & Ornamen Vektor.
 */
export async function buildFabricShapeElement(el: ShapeElement): Promise<FabricObject | null> {
  if (el.shapeType === 'ornament') {
    const color = el.fill && el.fill !== 'transparent' ? el.fill : el.stroke || '#B48A3E';
    const svgUrl = ornamentSvgToDataUrl(el.ornamentId || 'seal-medal', color);
    try {
      const htmlImg = await loadHtmlImage(svgUrl);
      return new FabricImage(htmlImg, {
        left: el.x,
        top: el.y,
        originX: 'left',
        originY: 'top',
        scaleX: Math.max(16, el.width) / Math.max(1, htmlImg.naturalWidth),
        scaleY: Math.max(16, el.height) / Math.max(1, htmlImg.naturalHeight),
        angle: el.rotation || 0,
        opacity: el.opacity ?? 1,
      });
    } catch {
      return null;
    }
  }

  if (el.shapeType === 'line') {
    return new Line([0, 0, el.width, 0], {
      left: el.x,
      top: el.y,
      originX: 'left',
      originY: 'top',
      stroke: el.stroke || el.fill || '#0F172A',
      strokeWidth: Math.max(1, el.strokeWidth || 2),
      angle: el.rotation || 0,
      opacity: el.opacity ?? 1,
    });
  }

  if (el.shapeType === 'circle') {
    return new Ellipse({
      left: el.x,
      top: el.y,
      originX: 'left',
      originY: 'top',
      rx: Math.max(5, el.width / 2),
      ry: Math.max(5, el.height / 2),
      fill: el.fill || 'transparent',
      stroke: el.stroke || '#0F172A',
      strokeWidth: el.strokeWidth ?? 0,
      angle: el.rotation || 0,
      opacity: el.opacity ?? 1,
    });
  }

  return new Rect({
    left: el.x,
    top: el.y,
    originX: 'left',
    originY: 'top',
    width: Math.max(10, el.width),
    height: Math.max(10, el.height),
    rx: el.borderRadius || 0,
    ry: el.borderRadius || 0,
    fill: el.fill || 'transparent',
    stroke: el.stroke || '#0F172A',
    strokeWidth: el.strokeWidth ?? 0,
    angle: el.rotation || 0,
    opacity: el.opacity ?? 1,
  });
}

/**
 * Menerapkan latar halaman (warna solid, bingkai SVG bawaan, atau aset unggahan fit/cover).
 */
export async function applyPageBackgroundToCanvas(
  canvas: Canvas | StaticCanvas,
  background: PageBackground,
  paper: PaperConfig,
  assetUrls: Record<string, string>
): Promise<void> {
  const { logicalWidth, logicalHeight } = paper;
  canvas.backgroundColor = '#FFFFFF';
  canvas.backgroundImage = undefined;

  if (background.type === 'color') {
    canvas.backgroundColor = background.hex || '#FFFFFF';
    return;
  }

  if (background.type === 'frame') {
    const svgUrl = frameSvgToDataUrl(
      background.frameId,
      logicalWidth,
      logicalHeight,
      background.accentColor,
      background.bgColor
    );
    const htmlImg = await loadHtmlImage(svgUrl);
    const bgImg = new FabricImage(htmlImg, {
      left: 0,
      top: 0,
      originX: 'left',
      originY: 'top',
      scaleX: logicalWidth / htmlImg.naturalWidth,
      scaleY: logicalHeight / htmlImg.naturalHeight,
    });
    canvas.backgroundImage = bgImg;
    return;
  }

  if (background.type === 'asset') {
    const url = assetUrls[background.assetId];
    if (!url) return;
    const htmlImg = await loadHtmlImage(url);
    const imgW = htmlImg.naturalWidth || logicalWidth;
    const imgH = htmlImg.naturalHeight || logicalHeight;

    const scale =
      background.fit === 'contain'
        ? Math.min(logicalWidth / imgW, logicalHeight / imgH)
        : Math.max(logicalWidth / imgW, logicalHeight / imgH);

    const drawW = imgW * scale;
    const drawH = imgH * scale;

    const bgImg = new FabricImage(htmlImg, {
      left: (logicalWidth - drawW) / 2,
      top: (logicalHeight - drawH) / 2,
      originX: 'left',
      originY: 'top',
      scaleX: scale,
      scaleY: scale,
    });
    canvas.backgroundImage = bgImg;
  }
}

/**
 * Merender 1 halaman utuh ke Fabric Canvas atau StaticCanvas.
 */
export async function renderPageToFabricCanvas(
  canvas: Canvas | StaticCanvas,
  page: PageSchema,
  ctx: RenderContextData
): Promise<Map<string, FabricObject>> {
  canvas.clear();
  await applyPageBackgroundToCanvas(canvas, page.background, ctx.paper, ctx.assetUrls);

  const objectMap = new Map<string, FabricObject>();

  for (const el of page.elements) {
    if (!el.visible) continue;

    let fabricObj: FabricObject | null = null;
    if (el.type === 'text') {
      fabricObj = buildFabricTextElement(el, ctx);
    } else if (el.type === 'image') {
      fabricObj = await buildFabricImageElement(el, ctx);
    } else if (el.type === 'qr') {
      fabricObj = await buildFabricQrElement(el, ctx);
    } else if (el.type === 'table') {
      fabricObj = buildFabricTableElement(el, ctx);
    } else if (el.type === 'shape') {
      fabricObj = await buildFabricShapeElement(el);
    }

    if (fabricObj) {
      // Tag custom metadata for interactive selection & sync
      (fabricObj as FabricObject & { data?: { elementId: string } }).data = {
        elementId: el.id,
      };
      if (ctx.interactive) {
        const isTouchViewport =
          typeof window !== 'undefined' &&
          (window.innerWidth < 1024 || navigator.maxTouchPoints > 0);
        fabricObj.set({
          selectable: !el.locked,
          evented: !el.locked,
          lockMovementX: el.locked,
          lockMovementY: el.locked,
          lockScalingX: el.locked,
          lockScalingY: el.locked,
          lockUniScaling: Boolean(el.keepAspectRatio),
          lockRotation: el.locked,
          cornerStyle: 'circle',
          cornerSize: isTouchViewport ? 18 : 10,
          touchCornerSize: 30,
          transparentCorners: false,
          cornerColor: '#4F46E5',
          borderColor: '#4F46E5',
          borderScaleFactor: 1.5,
        });
      }
      canvas.add(fabricObj);
      objectMap.set(el.id, fabricObj);
    }
  }

  canvas.requestRenderAll();
  return objectMap;
}
