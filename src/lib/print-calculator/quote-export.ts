import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import { formatIdr } from '@/src/lib/cloud/pricing-engine';
import {
  PAYMENT_METHOD_META,
  PAYMENT_STATUS_META,
  QUOTE_STATUS_META,
  type PrintQuoteRecord,
  type PrintShopConfig,
  type ThermalWidthMm,
} from './types';

function toAsciiSafe(text: string): string {
  return text
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/×/g, 'x')
    .replace(/–|—/g, '-')
    .replace(/·/g, '|')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const clean = toAsciiSafe(text);
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
        let slice = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(slice + ch, fontSize) > maxWidth && slice) {
            lines.push(slice);
            slice = ch;
          } else {
            slice += ch;
          }
        }
        current = slice;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function formatDateTimeId(iso?: string): string {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 16);
  }
}

async function embedDataUrlImage(
  pdfDoc: PDFDocument,
  dataUrl?: string
): Promise<PDFImage | null> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  try {
    const [header, b64] = dataUrl.split(',');
    if (!b64) return null;
    const raw = atob(b64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) {
      bytes[i] = raw.charCodeAt(i);
    }
    if (header.includes('image/png')) {
      return await pdfDoc.embedPng(bytes);
    }
    if (header.includes('image/jpeg') || header.includes('image/jpg')) {
      return await pdfDoc.embedJpg(bytes);
    }
    // WebP fallback via canvas -> PNG
    if (typeof document !== 'undefined') {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = dataUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0);
      const pngUrl = canvas.toDataURL('image/png');
      canvas.width = 0;
      canvas.height = 0;
      return embedDataUrlImage(pdfDoc, pngUrl);
    }
    return null;
  } catch {
    return null;
  }
}

// ============================================================================
// 1. NOTA PENAWARAN / INVOICE A4 PDF (dengan Logo Toko, QRIS, DP/Lunas, PPN)
// ============================================================================

export interface QuoteExportTierOptions {
  allowShopBranding?: boolean;
  allowPaymentDetails?: boolean;
  showFreeWatermark?: boolean;
}

export async function generateQuotePdfBlob(
  quote: PrintQuoteRecord,
  shopConfig?: PrintShopConfig | null,
  tierOptions?: QuoteExportTierOptions
): Promise<Blob> {
  const allowShopBranding = tierOptions?.allowShopBranding ?? true;
  const allowPaymentDetails = tierOptions?.allowPaymentDetails ?? true;
  const showFreeWatermark = tierOptions?.showFreeWatermark ?? false;

  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const logoImg = allowShopBranding
    ? await embedDataUrlImage(pdfDoc, shopConfig?.shopLogoDataUrl)
    : null;
  const qrisImg = allowShopBranding
    ? await embedDataUrlImage(pdfDoc, shopConfig?.shopQrisDataUrl)
    : null;

  const pageWidth = 595.28; // A4 portrait pt
  const pageHeight = 841.89;
  const marginX = 44;
  const contentWidth = pageWidth - marginX * 2;
  const darkInk = rgb(0.09, 0.09, 0.11);
  const mutedInk = rgb(0.38, 0.38, 0.42);
  const accentInk = rgb(0.31, 0.27, 0.9);
  const borderCol = rgb(0.87, 0.87, 0.89);
  const lightFill = rgb(0.97, 0.97, 0.98);
  const greenInk = rgb(0.08, 0.5, 0.24);
  const amberInk = rgb(0.75, 0.42, 0.04);
  const roseInk = rgb(0.78, 0.12, 0.22);

  let page: PDFPage = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - 44;

  const ensureSpace = (neededHeight: number) => {
    if (cursorY - neededHeight < 62) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      cursorY = pageHeight - 48;
    }
  };

  const drawRightText = (
    text: string,
    y: number,
    size: number,
    font: PDFFont,
    color = darkInk,
    rightX = pageWidth - marginX
  ) => {
    const safe = toAsciiSafe(text);
    const w = font.widthOfTextAtSize(safe, size);
    page.drawText(safe, { x: rightX - w, y, size, font, color });
  };

  // Header Band with optional Logo
  let textLeftX = marginX;
  let logoBottomY = cursorY;
  if (logoImg) {
    const maxLogoH = 42;
    const maxLogoW = 92;
    const scale = Math.min(maxLogoW / logoImg.width, maxLogoH / logoImg.height);
    const drawW = logoImg.width * scale;
    const drawH = logoImg.height * scale;
    page.drawImage(logoImg, {
      x: marginX,
      y: cursorY - drawH + 12,
      width: drawW,
      height: drawH,
    });
    textLeftX = marginX + drawW + 12;
    logoBottomY = cursorY - drawH + 4;
  }

  const shopName = toAsciiSafe(quote.shopName || 'Percetakan Digital');
  page.drawText(shopName, {
    x: textLeftX,
    y: cursorY,
    size: 15,
    font: fontBold,
    color: darkInk,
  });

  const payStatus = allowPaymentDetails ? (quote.paymentStatus ?? 'unpaid') : 'unpaid';
  const docHeading =
    !allowPaymentDetails
      ? 'NOTA PENAWARAN CETAK'
      : payStatus === 'paid'
        ? 'NOTA LUNAS CETAK'
        : payStatus === 'dp'
          ? 'NOTA TRANSAKSI (DP)'
          : 'NOTA PENAWARAN CETAK';

  drawRightText(docHeading, cursorY + 2, 11, fontBold, accentInk);
  cursorY -= 15;

  const leftInfoMaxW = 300 - (textLeftX - marginX);
  if (quote.shopAddress) {
    const addrLines = wrapLines(quote.shopAddress, fontRegular, 8.3, Math.max(150, leftInfoMaxW));
    for (const ln of addrLines) {
      page.drawText(ln, {
        x: textLeftX,
        y: cursorY,
        size: 8.3,
        font: fontRegular,
        color: mutedInk,
      });
      cursorY -= 10.5;
    }
  }
  if (quote.shopPhone) {
    page.drawText(toAsciiSafe(`Telp / WA: ${quote.shopPhone}`), {
      x: textLeftX,
      y: cursorY,
      size: 8.3,
      font: fontRegular,
      color: mutedInk,
    });
    cursorY -= 10.5;
  }

  // Right metadata block
  const metaTopY = pageHeight - 60;
  drawRightText(`No. Nota: ${quote.quoteNumber}`, metaTopY, 9, fontBold, darkInk);
  drawRightText(
    `Tanggal: ${formatDateTimeId(quote.createdAt)}`,
    metaTopY - 12,
    8.3,
    fontRegular,
    mutedInk
  );
  drawRightText(
    `Profil: ${quote.profileName} | Status: ${QUOTE_STATUS_META[quote.status]?.label ?? quote.status}`,
    metaTopY - 23,
    8.2,
    fontRegular,
    mutedInk
  );
  if (quote.estimatedFinishAt) {
    drawRightText(
      `Estimasi Selesai: ${formatDateTimeId(quote.estimatedFinishAt)}`,
      metaTopY - 34,
      8.2,
      fontBold,
      accentInk
    );
  }

  cursorY = Math.min(cursorY, logoBottomY, metaTopY - 46);
  page.drawLine({
    start: { x: marginX, y: cursorY },
    end: { x: pageWidth - marginX, y: cursorY },
    thickness: 1,
    color: borderCol,
  });
  cursorY -= 16;

  // Customer & Payment Status Box
  page.drawRectangle({
    x: marginX,
    y: cursorY - 38,
    width: contentWidth,
    height: 48,
    color: lightFill,
    borderColor: borderCol,
    borderWidth: 0.75,
  });
  page.drawText('Kepada Pelanggan:', {
    x: marginX + 10,
    y: cursorY - 4,
    size: 7.8,
    font: fontBold,
    color: mutedInk,
  });
  page.drawText(toAsciiSafe(quote.customerName || 'Pelanggan Umum'), {
    x: marginX + 10,
    y: cursorY - 17,
    size: 10,
    font: fontBold,
    color: darkInk,
  });
  if (quote.customerPhone) {
    page.drawText(toAsciiSafe(`Kontak: ${quote.customerPhone}`), {
      x: marginX + 10,
      y: cursorY - 29,
      size: 8.3,
      font: fontRegular,
      color: mutedInk,
    });
  }

  const payColor =
    payStatus === 'paid' ? greenInk : payStatus === 'dp' ? amberInk : roseInk;
  const payMethodLabel = PAYMENT_METHOD_META[quote.paymentMethod ?? 'cash'];
  drawRightText(
    `Total File: ${quote.items.length} | Lembar Fisik: ${quote.totalSheets} lbr`,
    cursorY - 14,
    8.8,
    fontBold,
    darkInk,
    pageWidth - marginX - 10
  );
  drawRightText(
    `Pembayaran: ${PAYMENT_STATUS_META[payStatus].label} (${payMethodLabel})`,
    cursorY - 28,
    8.5,
    fontBold,
    payColor,
    pageWidth - marginX - 10
  );
  cursorY -= 56;

  // Table header
  const drawTableHeader = () => {
    page.drawRectangle({
      x: marginX,
      y: cursorY - 16,
      width: contentWidth,
      height: 20,
      color: rgb(0.15, 0.16, 0.2),
    });
    page.drawText('No', {
      x: marginX + 6,
      y: cursorY - 10,
      size: 8.5,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    page.drawText('Dokumen & Spesifikasi Cetak', {
      x: marginX + 26,
      y: cursorY - 10,
      size: 8.5,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    drawRightText(
      'Lembar',
      cursorY - 10,
      8.5,
      fontBold,
      rgb(1, 1, 1),
      pageWidth - marginX - 96
    );
    drawRightText(
      'Subtotal',
      cursorY - 10,
      8.5,
      fontBold,
      rgb(1, 1, 1),
      pageWidth - marginX - 8
    );
    cursorY -= 24;
  };

  drawTableHeader();

  // Item rows
  quote.items.forEach((item, idx) => {
    const specLine1 = `${item.paperName} | ${
      item.sideMode === 'duplex' ? 'Dupleks (2 Sisi)' : 'Satu Sisi'
    } | ${item.nupLayoutLabel} | Kualitas: ${item.printQualityLabel}`;
    const specLine2 = `Hal: ${item.pageRangeLabel} (${item.selectedPagesCount} hal.) x ${item.copies} rangkap | Warna sisi: ${item.tierCounts.bw} BW, ${item.tierCounts.color_low} <=30%, ${item.tierCounts.color_mid} <=60%, ${item.tierCounts.color_high} >60%`;

    const serviceBits: string[] = [];
    if (item.coverLabel) serviceBits.push(`Cover: ${item.coverLabel}`);
    if (item.finishingSummary) serviceBits.push(`Finishing: ${item.finishingSummary}`);
    if (item.cuttingSummary) serviceBits.push(`Potong: ${item.cuttingSummary}`);
    if (item.editSummary) serviceBits.push(`Edit: ${item.editSummary}`);
    const serviceText = serviceBits.join(' | ');

    const nameLines = wrapLines(item.fileName, fontBold, 9.5, 320);
    const spec1Lines = wrapLines(specLine1, fontRegular, 8, 320);
    const spec2Lines = wrapLines(specLine2, fontRegular, 8, 320);
    const serviceLines = serviceText ? wrapLines(serviceText, fontRegular, 7.8, 320) : [];

    const rowHeight =
      nameLines.length * 12 +
      spec1Lines.length * 10.5 +
      spec2Lines.length * 10.5 +
      serviceLines.length * 10 +
      14;

    ensureSpace(rowHeight + 8);
    const topY = cursorY;

    page.drawText(`${idx + 1}.`, {
      x: marginX + 6,
      y: topY,
      size: 9,
      font: fontBold,
      color: mutedInk,
    });

    let lineY = topY;
    for (const ln of nameLines) {
      page.drawText(ln, {
        x: marginX + 26,
        y: lineY,
        size: 9.5,
        font: fontBold,
        color: darkInk,
      });
      lineY -= 12;
    }
    for (const ln of spec1Lines) {
      page.drawText(ln, {
        x: marginX + 26,
        y: lineY,
        size: 8,
        font: fontRegular,
        color: mutedInk,
      });
      lineY -= 10.5;
    }
    for (const ln of spec2Lines) {
      page.drawText(ln, {
        x: marginX + 26,
        y: lineY,
        size: 8,
        font: fontRegular,
        color: mutedInk,
      });
      lineY -= 10.5;
    }
    for (const ln of serviceLines) {
      page.drawText(ln, {
        x: marginX + 26,
        y: lineY,
        size: 7.8,
        font: fontRegular,
        color: accentInk,
      });
      lineY -= 10;
    }

    drawRightText(
      `${item.totalPhysicalSheets} lbr`,
      topY,
      8.8,
      fontRegular,
      darkInk,
      pageWidth - marginX - 96
    );
    drawRightText(
      formatIdr(item.fileTotalIdr),
      topY,
      9.2,
      fontBold,
      darkInk,
      pageWidth - marginX - 8
    );

    cursorY = lineY - 4;
    page.drawLine({
      start: { x: marginX, y: cursorY },
      end: { x: pageWidth - marginX, y: cursorY },
      thickness: 0.6,
      color: borderCol,
    });
    cursorY -= 12;
  });

  // Order-level extras
  if (quote.orderExtras.length > 0) {
    ensureSpace(36 + quote.orderExtras.length * 14);
    page.drawText('Layanan Tambahan Order (Potong / Edit)', {
      x: marginX,
      y: cursorY,
      size: 9,
      font: fontBold,
      color: darkInk,
    });
    cursorY -= 14;
    for (const ex of quote.orderExtras) {
      page.drawText(
        toAsciiSafe(`- ${ex.label} (${ex.quantity}x @ ${formatIdr(ex.unitPriceIdr)})`),
        {
          x: marginX + 8,
          y: cursorY,
          size: 8.5,
          font: fontRegular,
          color: mutedInk,
        }
      );
      drawRightText(
        formatIdr(ex.subtotalIdr),
        cursorY,
        8.8,
        fontBold,
        darkInk,
        pageWidth - marginX - 8
      );
      cursorY -= 13;
    }
    cursorY -= 6;
  }

  // Bottom 2-column zone: Left (QRIS & Bank Transfer), Right (Financial Summary)
  ensureSpace(195);
  const summaryStartY = cursorY;

  // Left: QRIS & Bank Info
  let leftY = summaryStartY;
  const hasBank =
    allowShopBranding && Boolean(shopConfig?.shopBankName && shopConfig?.shopBankAccount);
  if (allowShopBranding && (qrisImg || hasBank)) {
    page.drawText('Informasi Pembayaran', {
      x: marginX,
      y: leftY,
      size: 8.8,
      font: fontBold,
      color: darkInk,
    });
    leftY -= 12;
    if (qrisImg) {
      const qrisSize = 88;
      page.drawRectangle({
        x: marginX,
        y: leftY - qrisSize - 4,
        width: qrisSize + 8,
        height: qrisSize + 8,
        color: rgb(1, 1, 1),
        borderColor: borderCol,
        borderWidth: 0.75,
      });
      const qScale = Math.min(qrisSize / qrisImg.width, qrisSize / qrisImg.height);
      const qW = qrisImg.width * qScale;
      const qH = qrisImg.height * qScale;
      page.drawImage(qrisImg, {
        x: marginX + 4 + (qrisSize - qW) / 2,
        y: leftY - qrisSize + (qrisSize - qH) / 2,
        width: qW,
        height: qH,
      });
      page.drawText('Scan QRIS untuk bayar', {
        x: marginX + 6,
        y: leftY - qrisSize - 14,
        size: 7.4,
        font: fontRegular,
        color: mutedInk,
      });
      leftY -= qrisSize + 24;
    }
    if (hasBank && shopConfig) {
      page.drawText(toAsciiSafe(`Transfer: ${shopConfig.shopBankName}`), {
        x: marginX,
        y: leftY,
        size: 8.3,
        font: fontBold,
        color: darkInk,
      });
      leftY -= 11;
      page.drawText(toAsciiSafe(`No. Rek: ${shopConfig.shopBankAccount}`), {
        x: marginX,
        y: leftY,
        size: 8.3,
        font: fontRegular,
        color: mutedInk,
      });
      leftY -= 11;
      if (shopConfig.shopBankHolder) {
        page.drawText(toAsciiSafe(`a.n. ${shopConfig.shopBankHolder}`), {
          x: marginX,
          y: leftY,
          size: 8.3,
          font: fontRegular,
          color: mutedInk,
        });
        leftY -= 11;
      }
    }
  }

  // Right: Summary table
  let rightY = summaryStartY;
  const summaryBoxW = 270;
  const summaryX = pageWidth - marginX - summaryBoxW;
  const drawSummaryRow = (label: string, value: string, bold = false, color = darkInk) => {
    page.drawText(toAsciiSafe(label), {
      x: summaryX,
      y: rightY,
      size: bold ? 10 : 8.5,
      font: bold ? fontBold : fontRegular,
      color: bold ? darkInk : mutedInk,
    });
    drawRightText(
      value,
      rightY,
      bold ? 11 : 8.8,
      bold ? fontBold : fontRegular,
      color,
      pageWidth - marginX
    );
    rightY -= bold ? 17 : 13.5;
  };

  drawSummaryRow('Subtotal Cetak', formatIdr(quote.printSubtotalIdr));
  if (quote.servicesSubtotalIdr > 0) {
    drawSummaryRow('Cover, Jilid, Finishing & Jasa File', formatIdr(quote.servicesSubtotalIdr));
  }
  if (quote.orderExtrasSubtotalIdr > 0) {
    drawSummaryRow('Jasa Tambahan Order', formatIdr(quote.orderExtrasSubtotalIdr));
  }
  if (quote.wholesaleDiscountIdr > 0) {
    drawSummaryRow(
      `Diskon Grosir (${quote.wholesaleDiscountPct}%)`,
      `-${formatIdr(quote.wholesaleDiscountIdr)}`,
      false,
      greenInk
    );
  }
  if ((quote.expressFeeIdr ?? 0) > 0) {
    drawSummaryRow(
      quote.expressLabel || 'Biaya Express / Kilat',
      `+${formatIdr(quote.expressFeeIdr ?? 0)}`,
      false,
      amberInk
    );
  }
  if ((quote.manualDiscountIdr ?? 0) > 0) {
    const discLabel = quote.manualDiscountNote
      ? `Diskon Kasir (${quote.manualDiscountNote.slice(0, 22)})`
      : 'Diskon Manual Kasir';
    drawSummaryRow(discLabel, `-${formatIdr(quote.manualDiscountIdr ?? 0)}`, false, greenInk);
  }
  if (quote.minOrderAdjustmentIdr > 0) {
    drawSummaryRow(
      'Penyesuaian Minimal Order',
      `+${formatIdr(quote.minOrderAdjustmentIdr)}`,
      false,
      accentInk
    );
  }
  if ((quote.ppnAmountIdr ?? 0) > 0) {
    drawSummaryRow(
      `PPN (${quote.ppnRatePct ?? 11}%)`,
      `+${formatIdr(quote.ppnAmountIdr ?? 0)}`
    );
  }
  if (quote.roundingAdjustmentIdr !== 0) {
    const sign = quote.roundingAdjustmentIdr > 0 ? '+' : '-';
    drawSummaryRow(
      `Pembulatan (Rp${quote.roundingStepIdr})`,
      `${sign}${formatIdr(Math.abs(quote.roundingAdjustmentIdr))}`
    );
  }

  page.drawLine({
    start: { x: summaryX, y: rightY + 6 },
    end: { x: pageWidth - marginX, y: rightY + 6 },
    thickness: 1.2,
    color: darkInk,
  });
  rightY -= 6;
  drawSummaryRow('TOTAL BAYAR', formatIdr(quote.grandTotalIdr), true, accentInk);

  if (payStatus === 'dp') {
    drawSummaryRow(
      'Sudah Dibayar (DP)',
      formatIdr(quote.paidAmountIdr ?? 0),
      false,
      greenInk
    );
    drawSummaryRow(
      'SISA TAGIHAN',
      formatIdr(quote.remainingBalanceIdr ?? 0),
      true,
      roseInk
    );
  } else if (payStatus === 'paid') {
    drawSummaryRow(
      `DIBAYAR LUNAS (${payMethodLabel})`,
      formatIdr(quote.grandTotalIdr),
      false,
      greenInk
    );
  }

  cursorY = Math.min(leftY, rightY) - 10;

  if (quote.notes) {
    ensureSpace(44);
    page.drawText('Catatan Order:', {
      x: marginX,
      y: cursorY,
      size: 8.5,
      font: fontBold,
      color: darkInk,
    });
    cursorY -= 12;
    const noteLines = wrapLines(quote.notes, fontRegular, 8.3, contentWidth);
    for (const ln of noteLines) {
      page.drawText(ln, {
        x: marginX,
        y: cursorY,
        size: 8.3,
        font: fontRegular,
        color: mutedInk,
      });
      cursorY -= 11;
    }
  }

  if (quote.shopFooterNote) {
    const footerLines = wrapLines(quote.shopFooterNote, fontRegular, 7.8, contentWidth);
    let fy = (showFreeWatermark ? 44 : 34) + (footerLines.length - 1) * 10;
    for (const ln of footerLines) {
      page.drawText(ln, {
        x: marginX,
        y: fy,
        size: 7.8,
        font: fontRegular,
        color: mutedInk,
      });
      fy -= 10;
    }
  }

  if (showFreeWatermark) {
    page.drawText('Dihitung dengan Kalkulator Cetak myCertiCraft', {
      x: marginX,
      y: 22,
      size: 7.5,
      font: fontRegular,
      color: mutedInk,
    });
  }

  const pdfBytes = await pdfDoc.save();
  return new Blob([pdfBytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' });
}

// ============================================================================
// 2. STRUK THERMAL 58mm & 80mm (PDF Presisi mm + Cetak Langsung via Iframe)
// ============================================================================

export async function generateThermalReceiptPdfBlob(
  quote: PrintQuoteRecord,
  widthMm: ThermalWidthMm = 58,
  shopConfig?: PrintShopConfig | null
): Promise<Blob> {
  const pdfDoc = await PDFDocument.create();
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);
  const fontBold = await pdfDoc.embedFont(StandardFonts.CourierBold);

  const logoImg = await embedDataUrlImage(pdfDoc, shopConfig?.shopLogoDataUrl);
  const qrisImg = await embedDataUrlImage(pdfDoc, shopConfig?.shopQrisDataUrl);

  // Convert mm to PDF points (1 mm = 2.83465 pt)
  const pageWidth = widthMm === 80 ? 226.77 : 164.41;
  const padX = widthMm === 80 ? 12 : 8;
  const innerW = pageWidth - padX * 2;
  const baseFontSize = widthMm === 80 ? 8.2 : 7.0;
  const smallSize = widthMm === 80 ? 7.2 : 6.2;
  const titleSize = widthMm === 80 ? 10.5 : 8.8;
  const lineH = widthMm === 80 ? 10.5 : 9.0;

  type DrawOp = (page: PDFPage, y: number) => void;
  const ops: Array<{ height: number; draw: DrawOp }> = [];

  const pushText = (
    text: string,
    opts?: { bold?: boolean; size?: number; align?: 'left' | 'center' | 'right' }
  ) => {
    const f = opts?.bold ? fontBold : fontMono;
    const sz = opts?.size ?? baseFontSize;
    const lines = wrapLines(text, f, sz, innerW);
    for (const ln of lines) {
      ops.push({
        height: sz + 3,
        draw: (p, y) => {
          const w = f.widthOfTextAtSize(ln, sz);
          let x = padX;
          if (opts?.align === 'center') x = (pageWidth - w) / 2;
          else if (opts?.align === 'right') x = pageWidth - padX - w;
          p.drawText(ln, { x, y, size: sz, font: f, color: rgb(0, 0, 0) });
        },
      });
    }
  };

  const pushPair = (left: string, right: string, bold = false) => {
    const f = bold ? fontBold : fontMono;
    const sz = bold ? baseFontSize + 0.5 : baseFontSize;
    const safeR = toAsciiSafe(right);
    const rw = f.widthOfTextAtSize(safeR, sz);
    const maxLeftW = Math.max(40, innerW - rw - 6);
    const leftLines = wrapLines(left, f, sz, maxLeftW);
    leftLines.forEach((ln, idx) => {
      ops.push({
        height: sz + 3.2,
        draw: (p, y) => {
          p.drawText(ln, { x: padX, y, size: sz, font: f, color: rgb(0, 0, 0) });
          if (idx === 0) {
            p.drawText(safeR, {
              x: pageWidth - padX - rw,
              y,
              size: sz,
              font: f,
              color: rgb(0, 0, 0),
            });
          }
        },
      });
    });
  };

  const pushDivider = (dashed = true) => {
    ops.push({
      height: 8,
      draw: (p, y) => {
        if (dashed) {
          const dashCount = Math.floor(innerW / fontMono.widthOfTextAtSize('-', smallSize));
          p.drawText('-'.repeat(Math.max(10, dashCount)), {
            x: padX,
            y: y + 1,
            size: smallSize,
            font: fontMono,
            color: rgb(0.25, 0.25, 0.25),
          });
        } else {
          p.drawLine({
            start: { x: padX, y: y + 3 },
            end: { x: pageWidth - padX, y: y + 3 },
            thickness: 0.8,
            color: rgb(0, 0, 0),
          });
        }
      },
    });
  };

  if (logoImg) {
    const maxW = widthMm === 80 ? 84 : 62;
    const maxH = 34;
    const sc = Math.min(maxW / logoImg.width, maxH / logoImg.height);
    const drawW = logoImg.width * sc;
    const drawH = logoImg.height * sc;
    ops.push({
      height: drawH + 6,
      draw: (p, y) => {
        p.drawImage(logoImg, {
          x: (pageWidth - drawW) / 2,
          y: y - drawH + 8,
          width: drawW,
          height: drawH,
        });
      },
    });
  }

  pushText(quote.shopName || 'PERCETAKAN DIGITAL', {
    bold: true,
    size: titleSize,
    align: 'center',
  });
  if (quote.shopAddress) pushText(quote.shopAddress, { size: smallSize, align: 'center' });
  if (quote.shopPhone) pushText(`WA: ${quote.shopPhone}`, { size: smallSize, align: 'center' });
  pushDivider(true);

  pushPair('Nota', quote.quoteNumber, true);
  pushPair('Tgl', formatDateTimeId(quote.createdAt));
  pushPair('Plg', quote.customerName || 'Umum');
  if (quote.estimatedFinishAt) {
    pushPair('Selesai', formatDateTimeId(quote.estimatedFinishAt));
  }
  pushDivider(true);

  quote.items.forEach((it, idx) => {
    pushText(`${idx + 1}. ${it.fileName}`, { bold: true });
    pushText(
      `   ${it.paperName} | ${it.sideMode === 'duplex' ? '2 Sisi' : '1 Sisi'} | ${it.copies}x (${it.totalPhysicalSheets} lbr)`,
      { size: smallSize }
    );
    if (it.coverLabel || it.finishingSummary) {
      pushText(`   ${[it.coverLabel, it.finishingSummary].filter(Boolean).join(', ')}`, {
        size: smallSize,
      });
    }
    pushPair(
      `   BW:${it.tierCounts.bw} W:${
        it.tierCounts.color_low + it.tierCounts.color_mid + it.tierCounts.color_high
      }`,
      formatIdr(it.fileTotalIdr)
    );
  });

  if (quote.orderExtras.length > 0) {
    pushDivider(true);
    for (const ex of quote.orderExtras) {
      pushPair(`${ex.label} (${ex.quantity}x)`, formatIdr(ex.subtotalIdr));
    }
  }

  pushDivider(true);
  pushPair('Subtotal', formatIdr(quote.printSubtotalIdr + quote.servicesSubtotalIdr + quote.orderExtrasSubtotalIdr));
  if (quote.wholesaleDiscountIdr > 0) {
    pushPair(`Grosir ${quote.wholesaleDiscountPct}%`, `-${formatIdr(quote.wholesaleDiscountIdr)}`);
  }
  if ((quote.expressFeeIdr ?? 0) > 0) {
    pushPair('Express', `+${formatIdr(quote.expressFeeIdr ?? 0)}`);
  }
  if ((quote.manualDiscountIdr ?? 0) > 0) {
    pushPair('Diskon', `-${formatIdr(quote.manualDiscountIdr ?? 0)}`);
  }
  if ((quote.ppnAmountIdr ?? 0) > 0) {
    pushPair(`PPN ${quote.ppnRatePct ?? 11}%`, `+${formatIdr(quote.ppnAmountIdr ?? 0)}`);
  }
  if (quote.roundingAdjustmentIdr !== 0) {
    const sign = quote.roundingAdjustmentIdr > 0 ? '+' : '-';
    pushPair('Bulat', `${sign}${formatIdr(Math.abs(quote.roundingAdjustmentIdr))}`);
  }

  pushDivider(false);
  pushPair('TOTAL', formatIdr(quote.grandTotalIdr), true);

  const payStatus = quote.paymentStatus ?? 'unpaid';
  const methodLabel = PAYMENT_METHOD_META[quote.paymentMethod ?? 'cash'];
  pushPair('Status', `${PAYMENT_STATUS_META[payStatus].label} (${methodLabel})`);
  if (payStatus === 'dp') {
    pushPair('DP Dibayar', formatIdr(quote.paidAmountIdr ?? 0));
    pushPair('SISA BAYAR', formatIdr(quote.remainingBalanceIdr ?? 0), true);
  }

  if (qrisImg && payStatus !== 'paid') {
    pushDivider(true);
    pushText('SCAN QRIS PEMBAYARAN', { bold: true, size: smallSize, align: 'center' });
    const qSize = widthMm === 80 ? 110 : 90;
    ops.push({
      height: qSize + 8,
      draw: (p, y) => {
        p.drawImage(qrisImg, {
          x: (pageWidth - qSize) / 2,
          y: y - qSize + 8,
          width: qSize,
          height: qSize,
        });
      },
    });
  }

  if (shopConfig?.shopBankName && shopConfig?.shopBankAccount) {
    pushText(
      `Rek: ${shopConfig.shopBankName} ${shopConfig.shopBankAccount}`,
      { size: smallSize, align: 'center' }
    );
    if (shopConfig.shopBankHolder) {
      pushText(`a.n. ${shopConfig.shopBankHolder}`, { size: smallSize, align: 'center' });
    }
  }

  pushDivider(true);
  pushText(quote.shopFooterNote || 'Terima kasih atas pesanan Anda!', {
    size: smallSize,
    align: 'center',
  });

  const totalHeight = Math.max(
    180,
    ops.reduce((acc, o) => acc + o.height, 0) + 28 + lineH
  );

  const page = pdfDoc.addPage([pageWidth, totalHeight]);
  let y = totalHeight - 18;
  for (const op of ops) {
    op.draw(page, y);
    y -= op.height;
  }

  const bytes = await pdfDoc.save();
  return new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' });
}

function printHtmlViaHiddenIframe(htmlContent: string): void {
  if (typeof document === 'undefined') return;
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(htmlContent);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 1500);
    }
  };

  setTimeout(triggerPrint, 250);
}

export function printThermalReceiptDirect(
  quote: PrintQuoteRecord,
  widthMm: ThermalWidthMm = 58,
  shopConfig?: PrintShopConfig | null
): void {
  const payStatus = quote.paymentStatus ?? 'unpaid';
  const methodLabel = PAYMENT_METHOD_META[quote.paymentMethod ?? 'cash'];
  const fontSizePx = widthMm === 80 ? 12 : 10.5;
  const logoHtml = shopConfig?.shopLogoDataUrl
    ? `<div style="text-align:center;margin-bottom:4px;"><img src="${shopConfig.shopLogoDataUrl}" style="max-height:40px;max-width:70%;object-fit:contain;" /></div>`
    : '';
  const qrisHtml =
    shopConfig?.shopQrisDataUrl && payStatus !== 'paid'
      ? `<div style="text-align:center;margin-top:6px;border-top:1px dashed #000;padding-top:6px;"><div style="font-weight:700;font-size:${fontSizePx - 1}px;margin-bottom:4px;">SCAN QRIS</div><img src="${shopConfig.shopQrisDataUrl}" style="width:${widthMm === 80 ? '130px' : '105px'};height:auto;" /></div>`
      : '';

  const itemsHtml = quote.items
    .map(
      (it, idx) => `
      <div style="margin-bottom:5px;">
        <div style="font-weight:700;">${idx + 1}. ${escapeHtml(it.fileName)}</div>
        <div style="font-size:${fontSizePx - 1.5}px;">${escapeHtml(it.paperName)} · ${
        it.sideMode === 'duplex' ? '2 Sisi' : '1 Sisi'
      } · ${it.copies}× (${it.totalPhysicalSheets} lbr)</div>
        ${
          it.coverLabel || it.finishingSummary
            ? `<div style="font-size:${fontSizePx - 1.5}px;">${escapeHtml(
                [it.coverLabel, it.finishingSummary].filter(Boolean).join(', ')
              )}</div>`
            : ''
        }
        <div style="display:flex;justify-content:space-between;">
          <span>BW:${it.tierCounts.bw} W:${
        it.tierCounts.color_low + it.tierCounts.color_mid + it.tierCounts.color_high
      }</span>
          <span>${escapeHtml(formatIdr(it.fileTotalIdr))}</span>
        </div>
      </div>`
    )
    .join('');

  const extrasHtml = quote.orderExtras
    .map(
      (ex) => `
      <div style="display:flex;justify-content:space-between;">
        <span>${escapeHtml(ex.label)} (${ex.quantity}×)</span>
        <span>${escapeHtml(formatIdr(ex.subtotalIdr))}</span>
      </div>`
    )
    .join('');

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>Struk ${escapeHtml(quote.quoteNumber)}</title>
<style>
  @page { size: ${widthMm}mm auto; margin: 0; }
  body {
    width: ${widthMm}mm;
    margin: 0 auto;
    padding: 3mm 2.5mm;
    font-family: 'Courier New', Courier, monospace;
    font-size: ${fontSizePx}px;
    line-height: 1.35;
    color: #000;
    background: #fff;
    box-sizing: border-box;
  }
  .sep { border-top: 1px dashed #000; margin: 5px 0; }
  .sep-solid { border-top: 1.5px solid #000; margin: 5px 0; }
  .row { display: flex; justify-content: space-between; gap: 6px; }
  .center { text-align: center; }
  .bold { font-weight: 700; }
</style>
</head>
<body>
  ${logoHtml}
  <div class="center bold" style="font-size:${fontSizePx + 2}px;">${escapeHtml(
    quote.shopName || 'PERCETAKAN DIGITAL'
  )}</div>
  ${
    quote.shopAddress
      ? `<div class="center" style="font-size:${fontSizePx - 1.5}px;">${escapeHtml(
          quote.shopAddress
        )}</div>`
      : ''
  }
  ${
    quote.shopPhone
      ? `<div class="center" style="font-size:${fontSizePx - 1.5}px;">WA: ${escapeHtml(
          quote.shopPhone
        )}</div>`
      : ''
  }
  <div class="sep"></div>
  <div class="row"><span class="bold">Nota</span><span class="bold">${escapeHtml(
    quote.quoteNumber
  )}</span></div>
  <div class="row"><span>Tgl</span><span>${escapeHtml(formatDateTimeId(quote.createdAt))}</span></div>
  <div class="row"><span>Plg</span><span>${escapeHtml(quote.customerName || 'Umum')}</span></div>
  ${
    quote.estimatedFinishAt
      ? `<div class="row"><span>Selesai</span><span>${escapeHtml(
          formatDateTimeId(quote.estimatedFinishAt)
        )}</span></div>`
      : ''
  }
  <div class="sep"></div>
  ${itemsHtml}
  ${extrasHtml ? `<div class="sep"></div>${extrasHtml}` : ''}
  <div class="sep"></div>
  ${
    quote.wholesaleDiscountIdr > 0
      ? `<div class="row"><span>Grosir ${quote.wholesaleDiscountPct}%</span><span>-${escapeHtml(
          formatIdr(quote.wholesaleDiscountIdr)
        )}</span></div>`
      : ''
  }
  ${
    (quote.expressFeeIdr ?? 0) > 0
      ? `<div class="row"><span>Express</span><span>+${escapeHtml(
          formatIdr(quote.expressFeeIdr ?? 0)
        )}</span></div>`
      : ''
  }
  ${
    (quote.manualDiscountIdr ?? 0) > 0
      ? `<div class="row"><span>Diskon</span><span>-${escapeHtml(
          formatIdr(quote.manualDiscountIdr ?? 0)
        )}</span></div>`
      : ''
  }
  ${
    (quote.ppnAmountIdr ?? 0) > 0
      ? `<div class="row"><span>PPN ${quote.ppnRatePct ?? 11}%</span><span>+${escapeHtml(
          formatIdr(quote.ppnAmountIdr ?? 0)
        )}</span></div>`
      : ''
  }
  <div class="sep-solid"></div>
  <div class="row bold" style="font-size:${fontSizePx + 1.5}px;">
    <span>TOTAL</span>
    <span>${escapeHtml(formatIdr(quote.grandTotalIdr))}</span>
  </div>
  <div class="row"><span>Status</span><span>${escapeHtml(
    PAYMENT_STATUS_META[payStatus].label
  )} (${escapeHtml(methodLabel)})</span></div>
  ${
    payStatus === 'dp'
      ? `<div class="row"><span>DP Dibayar</span><span>${escapeHtml(
          formatIdr(quote.paidAmountIdr ?? 0)
        )}</span></div>
         <div class="row bold"><span>SISA BAYAR</span><span>${escapeHtml(
           formatIdr(quote.remainingBalanceIdr ?? 0)
         )}</span></div>`
      : ''
  }
  ${qrisHtml}
  ${
    shopConfig?.shopBankName && shopConfig?.shopBankAccount
      ? `<div class="center" style="margin-top:5px;font-size:${fontSizePx - 1.5}px;">Rek: ${escapeHtml(
          shopConfig.shopBankName
        )} ${escapeHtml(shopConfig.shopBankAccount)}${
          shopConfig.shopBankHolder ? ` a.n. ${escapeHtml(shopConfig.shopBankHolder)}` : ''
        }</div>`
      : ''
  }
  <div class="sep"></div>
  <div class="center" style="font-size:${fontSizePx - 1.5}px;">${escapeHtml(
    quote.shopFooterNote || 'Terima kasih telah mencetak bersama kami!'
  )}</div>
</body>
</html>`;

  printHtmlViaHiddenIframe(html);
}

// ============================================================================
// 3. SPK (SURAT PERINTAH KERJA) OPERATOR — TANPA HARGA / RUPIAH
// ============================================================================

export async function generateSpkPdfBlob(quote: PrintQuoteRecord): Promise<Blob> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const marginX = 40;
  const contentWidth = pageWidth - marginX * 2;
  const darkInk = rgb(0.08, 0.08, 0.1);
  const mutedInk = rgb(0.35, 0.35, 0.4);
  const borderCol = rgb(0.75, 0.77, 0.8);
  const bgLight = rgb(0.96, 0.97, 0.98);

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - 44;

  const ensureSpace = (needed: number) => {
    if (y - needed < 56) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - 44;
    }
  };

  // Header
  page.drawRectangle({
    x: marginX,
    y: y - 42,
    width: contentWidth,
    height: 54,
    color: rgb(0.11, 0.13, 0.17),
  });
  page.drawText('SURAT PERINTAH KERJA (SPK) — PRODUKSI CETAK', {
    x: marginX + 14,
    y: y - 10,
    size: 12.5,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText(
    toAsciiSafe(
      `${quote.shopName || 'Percetakan Digital'} | Dokumen Internal Operator (Tanpa Harga)`
    ),
    {
      x: marginX + 14,
      y: y - 27,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.82, 0.85, 0.9),
    }
  );
  const orderText = toAsciiSafe(quote.quoteNumber);
  const ow = fontBold.widthOfTextAtSize(orderText, 12);
  page.drawText(orderText, {
    x: pageWidth - marginX - 14 - ow,
    y: y - 18,
    size: 12,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  y -= 58;

  // Order Metadata strip
  page.drawRectangle({
    x: marginX,
    y: y - 54,
    width: contentWidth,
    height: 60,
    color: bgLight,
    borderColor: borderCol,
    borderWidth: 0.8,
  });
  page.drawText(toAsciiSafe(`Pelanggan: ${quote.customerName || 'Pelanggan Umum'}`), {
    x: marginX + 12,
    y: y - 10,
    size: 10,
    font: fontBold,
    color: darkInk,
  });
  page.drawText(
    toAsciiSafe(
      `Kontak WA: ${quote.customerPhone || '-'} | Masuk: ${formatDateTimeId(quote.createdAt)}`
    ),
    {
      x: marginX + 12,
      y: y - 26,
      size: 8.5,
      font: fontRegular,
      color: mutedInk,
    }
  );
  page.drawText(
    toAsciiSafe(
      `Prioritas: ${quote.expressEnabled ? 'EXPRESS / KILAT (PRIORITAS)' : 'Reguler'} | Estimasi Selesai: ${
        quote.estimatedFinishAt ? formatDateTimeId(quote.estimatedFinishAt) : 'Sesuai antrean'
      }`
    ),
    {
      x: marginX + 12,
      y: y - 42,
      size: 9,
      font: fontBold,
      color: quote.expressEnabled ? rgb(0.75, 0.15, 0.15) : darkInk,
    }
  );
  y -= 72;

  // Item Production Cards
  quote.items.forEach((it, idx) => {
    const bwRange = it.bwPageRangeSummary || (it.tierCounts.bw > 0 ? 'Lihat file' : 'Tidak ada');
    const colorCount =
      it.tierCounts.color_low + it.tierCounts.color_mid + it.tierCounts.color_high;
    const colorRange = it.colorPageRangeSummary || (colorCount > 0 ? 'Lihat file' : 'Tidak ada');

    const linesToDraw = [
      `Kertas & Mode : ${it.paperName} | ${
        it.sideMode === 'duplex' ? 'DUPLEKS (Bolak-Balik)' : 'SIMPLEKS (1 Sisi)'
      } | ${it.nupLayoutLabel} | Kualitas: ${it.printQualityLabel}`,
      `Jumlah Cetak  : ${it.copies} rangkap | ${it.selectedPagesCount} hal./rangkap | Total ${it.totalPhysicalSheets} lembar fisik (Rentang: ${it.pageRangeLabel})`,
      `Mesin BW      : ${it.tierCounts.bw} sisi | Hal. BW: ${bwRange}`,
      `Mesin Warna   : ${colorCount} sisi | Hal. Warna: ${colorRange}`,
    ];
    if (it.coverLabel) linesToDraw.push(`Cover / Jilid : ${it.coverLabel}`);
    if (it.finishingSummary) linesToDraw.push(`Finishing     : ${it.finishingSummary}`);
    if (it.cuttingSummary) linesToDraw.push(`Potong        : ${it.cuttingSummary}`);
    if (it.editSummary) linesToDraw.push(`Edit File     : ${it.editSummary}`);
    if (it.aiOperatorNote) linesToDraw.push(`Catatan AI    : ${it.aiOperatorNote}`);

    const wrappedAll: string[] = [];
    for (const l of linesToDraw) {
      wrappedAll.push(...wrapLines(l, fontRegular, 8.6, contentWidth - 24));
    }
    const cardH = 26 + wrappedAll.length * 12 + 24;
    ensureSpace(cardH + 10);

    page.drawRectangle({
      x: marginX,
      y: y - cardH + 12,
      width: contentWidth,
      height: cardH,
      borderColor: borderCol,
      borderWidth: 0.9,
      color: rgb(1, 1, 1),
    });

    page.drawText(toAsciiSafe(`${idx + 1}. ${it.fileName}`), {
      x: marginX + 12,
      y: y - 4,
      size: 10.2,
      font: fontBold,
      color: darkInk,
    });

    let lineY = y - 20;
    for (const ln of wrappedAll) {
      const isHighlightLine = ln.startsWith('Mesin ') || ln.startsWith('Catatan AI');
      page.drawText(ln, {
        x: marginX + 12,
        y: lineY,
        size: 8.6,
        font: isHighlightLine ? fontBold : fontRegular,
        color: isHighlightLine ? darkInk : mutedInk,
      });
      lineY -= 12;
    }

    // Operator checkboxes
    page.drawText(
      '[ ] Cetak BW    [ ] Cetak Warna    [ ] Cover / Jilid    [ ] Potong / QC Selesai',
      {
        x: marginX + 12,
        y: lineY - 4,
        size: 8.4,
        font: fontBold,
        color: darkInk,
      }
    );

    y -= cardH + 12;
  });

  if (quote.orderExtras.length > 0) {
    ensureSpace(40 + quote.orderExtras.length * 13);
    page.drawText('Instruksi Tambahan Order:', {
      x: marginX,
      y,
      size: 9.5,
      font: fontBold,
      color: darkInk,
    });
    y -= 14;
    for (const ex of quote.orderExtras) {
      page.drawText(toAsciiSafe(`[ ] ${ex.label} (Qty: ${ex.quantity})`), {
        x: marginX + 10,
        y,
        size: 8.8,
        font: fontRegular,
        color: darkInk,
      });
      y -= 13;
    }
    y -= 8;
  }

  if (quote.notes) {
    ensureSpace(50);
    page.drawText('Catatan Khusus Pelanggan / Kasir:', {
      x: marginX,
      y,
      size: 9.5,
      font: fontBold,
      color: darkInk,
    });
    y -= 13;
    for (const ln of wrapLines(quote.notes, fontRegular, 8.8, contentWidth)) {
      page.drawText(ln, { x: marginX, y, size: 8.8, font: fontRegular, color: mutedInk });
      y -= 12;
    }
  }

  // Sign-off footer
  ensureSpace(64);
  const sigY = Math.min(y - 24, 96);
  page.drawLine({
    start: { x: marginX, y: sigY + 14 },
    end: { x: marginX + 150, y: sigY + 14 },
    thickness: 0.7,
    color: borderCol,
  });
  page.drawText('Kasir / Penerima Order', {
    x: marginX + 20,
    y: sigY,
    size: 8,
    font: fontRegular,
    color: mutedInk,
  });

  page.drawLine({
    start: { x: pageWidth - marginX - 150, y: sigY + 14 },
    end: { x: pageWidth - marginX, y: sigY + 14 },
    thickness: 0.7,
    color: borderCol,
  });
  page.drawText('Operator Produksi / QC', {
    x: pageWidth - marginX - 125,
    y: sigY,
    size: 8,
    font: fontRegular,
    color: mutedInk,
  });

  const bytes = await pdfDoc.save();
  return new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' });
}

// ============================================================================
// 4. WHATSAPP RINGKASAN PENAWARAN / TRANSAKSI
// ============================================================================

export function formatWhatsAppQuoteSummary(
  quote: PrintQuoteRecord,
  shopConfig?: PrintShopConfig | null,
  tierOptions?: QuoteExportTierOptions
): string {
  const allowShopBranding = tierOptions?.allowShopBranding ?? true;
  const allowPaymentDetails = tierOptions?.allowPaymentDetails ?? true;
  const showFreeWatermark = tierOptions?.showFreeWatermark ?? false;

  const lines: string[] = [];
  lines.push(`*${quote.shopName || 'Percetakan Digital'}*`);
  lines.push(`Nota Order: *${quote.quoteNumber}*`);
  lines.push(`Tanggal: ${formatDateTimeId(quote.createdAt)}`);
  lines.push(`Pelanggan: ${quote.customerName || 'Pelanggan Umum'}`);
  if (allowPaymentDetails && quote.estimatedFinishAt) {
    lines.push(`Estimasi Selesai: *${formatDateTimeId(quote.estimatedFinishAt)}*`);
  }
  lines.push(`Profil Harga: ${quote.profileName}`);
  lines.push('--------------------------------');

  quote.items.forEach((item, idx) => {
    lines.push(`${idx + 1}. *${item.fileName}*`);
    lines.push(
      `   ${item.paperName} | ${item.sideMode === 'duplex' ? 'Dupleks' : 'Satu Sisi'} | ${item.nupLayoutLabel} | ${item.printQualityLabel}`
    );
    lines.push(
      `   Hal: ${item.pageRangeLabel} (${item.selectedPagesCount} hal.) × ${item.copies} rangkap = ${item.totalPhysicalSheets} lembar`
    );
    lines.push(
      `   Warna sisi: ${item.tierCounts.bw} BW · ${item.tierCounts.color_low} ≤30% · ${item.tierCounts.color_mid} ≤60% · ${item.tierCounts.color_high} >60%`
    );
    if (item.coverLabel) lines.push(`   Cover: ${item.coverLabel}`);
    if (item.finishingSummary) lines.push(`   Finishing: ${item.finishingSummary}`);
    if (item.cuttingSummary) lines.push(`   Jasa Potong: ${item.cuttingSummary}`);
    if (item.editSummary) lines.push(`   Jasa Edit: ${item.editSummary}`);
    lines.push(`   Subtotal: *${formatIdr(item.fileTotalIdr)}*`);
  });

  if (quote.orderExtras.length > 0) {
    lines.push('--------------------------------');
    lines.push('*Layanan Tambahan Order:*');
    for (const ex of quote.orderExtras) {
      lines.push(`- ${ex.label} (${ex.quantity}×): ${formatIdr(ex.subtotalIdr)}`);
    }
  }

  lines.push('--------------------------------');
  lines.push(`Total Lembar Fisik: ${quote.totalSheets} lembar`);
  if (quote.wholesaleDiscountIdr > 0) {
    lines.push(
      `Diskon Grosir (${quote.wholesaleDiscountPct}%): -${formatIdr(quote.wholesaleDiscountIdr)}`
    );
  }
  if ((quote.expressFeeIdr ?? 0) > 0) {
    lines.push(
      `${quote.expressLabel || 'Biaya Express'}: +${formatIdr(quote.expressFeeIdr ?? 0)}`
    );
  }
  if ((quote.manualDiscountIdr ?? 0) > 0) {
    lines.push(`Diskon Kasir: -${formatIdr(quote.manualDiscountIdr ?? 0)}`);
  }
  if (quote.minOrderAdjustmentIdr > 0) {
    lines.push(`Penyesuaian Minimal Order: +${formatIdr(quote.minOrderAdjustmentIdr)}`);
  }
  if ((quote.ppnAmountIdr ?? 0) > 0) {
    lines.push(`PPN (${quote.ppnRatePct ?? 11}%): +${formatIdr(quote.ppnAmountIdr ?? 0)}`);
  }
  if (quote.roundingAdjustmentIdr !== 0) {
    const sign = quote.roundingAdjustmentIdr > 0 ? '+' : '-';
    lines.push(
      `Pembulatan (Rp${quote.roundingStepIdr}): ${sign}${formatIdr(Math.abs(quote.roundingAdjustmentIdr))}`
    );
  }
  lines.push(`*TOTAL BAYAR: ${formatIdr(quote.grandTotalIdr)}*`);

  const payStatus = quote.paymentStatus ?? 'unpaid';
  if (allowPaymentDetails) {
    const methodLabel = PAYMENT_METHOD_META[quote.paymentMethod ?? 'cash'];
    lines.push(`Status Bayar: *${PAYMENT_STATUS_META[payStatus].label}* (${methodLabel})`);
    if (payStatus === 'dp') {
      lines.push(`DP Dibayar: ${formatIdr(quote.paidAmountIdr ?? 0)}`);
      lines.push(`*SISA TAGIHAN: ${formatIdr(quote.remainingBalanceIdr ?? 0)}*`);
    }
  }

  if (
    allowShopBranding &&
    shopConfig?.shopBankName &&
    shopConfig?.shopBankAccount &&
    payStatus !== 'paid'
  ) {
    lines.push('');
    lines.push(
      `Pembayaran Transfer: ${shopConfig.shopBankName} ${shopConfig.shopBankAccount}${
        shopConfig.shopBankHolder ? ` a.n. ${shopConfig.shopBankHolder}` : ''
      }`
    );
  }

  if (quote.notes) {
    lines.push('');
    lines.push(`Catatan: ${quote.notes}`);
  }
  if (quote.shopFooterNote) {
    lines.push('');
    lines.push(quote.shopFooterNote);
  }
  if (showFreeWatermark) {
    lines.push('');
    lines.push('_Dihitung dengan Kalkulator Cetak myCertiCraft_');
  }
  return lines.join('\n');
}

export function buildWhatsAppDirectUrl(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, '');
  const normalized = digits.startsWith('0')
    ? `62${digits.slice(1)}`
    : digits.startsWith('8')
      ? `62${digits}`
      : digits;
  const encoded = encodeURIComponent(text);
  return normalized
    ? `https://wa.me/${normalized}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}
