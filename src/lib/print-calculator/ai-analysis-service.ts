import { getEffectivePageTier } from './pricing-engine';
import type {
  AiAppliedFlags,
  AiAppliedSnapshot,
  AiColorSuggestion,
  AiDocumentAnalysis,
  AnalyzedPage,
  CartFileItem,
  PrintFileType,
  PrintPriceProfile,
} from './types';

export interface ServerAiPrintQuota {
  tier: 'free' | 'pro' | 'institution';
  isEligible: boolean;
  dateKey: string;
  periodKey: string;
  dailyLimit: number;
  dailyUsed: number;
  dailyRemaining: number;
  monthlyLimit: number;
  monthlyUsed: number;
  monthlyRemaining: number;
  addonBalance: number;
  addonMaxCap: number;
  maxPurchasableAddon: number;
  canUseIncluded: boolean;
  canUseAddon: boolean;
  canUseNow: boolean;
  nextSource: 'included' | 'addon' | 'none';
}

export interface FetchPrintAiQuotaResult {
  ok: boolean;
  aiReady?: boolean;
  quota?: ServerAiPrintQuota;
  error?: string;
}

export interface RequestPrintAiAnalysisResult {
  ok: boolean;
  code?:
    | 'tier_locked'
    | 'quota_exhausted'
    | 'ai_not_configured'
    | 'ai_key_error'
    | 'ai_rate_limited'
    | 'ai_timeout'
    | 'ai_parse_error'
    | 'ai_upstream_error'
    | 'rate_limited'
    | 'quota_sync_failed'
    | 'server_error';
  source?: 'included' | 'addon' | 'admin';
  quota?: ServerAiPrintQuota;
  analysis?: AiDocumentAnalysis;
  error?: string;
}

const MAX_SAMPLED_PAGES = 10;
const MAX_SINGLE_IMAGE_B64 = 155_000;

/**
 * Selects up to `maxPages` highest-value pages for multimodal AI inspection:
 * 1. Page 1 & last page (document type, cover, ending context)
 * 2. Borderline color pages (likely false positives from yellowed scan/shadows/hyperlinks)
 * 3. Suspected near-blank pages (very low ink density)
 * 4. Evenly spaced remaining pages across the document
 */
export function selectPriorityPagesForAi(
  pages: AnalyzedPage[],
  fileType: PrintFileType,
  maxPages = MAX_SAMPLED_PAGES
): AnalyzedPage[] {
  if (pages.length <= maxPages) {
    return [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  }

  const chosen = new Map<number, AnalyzedPage>();
  const addPage = (pg: AnalyzedPage | undefined) => {
    if (!pg || chosen.size >= maxPages) return;
    chosen.set(pg.pageNumber, pg);
  };

  // 1. First and last page
  addPage(pages[0]);
  addPage(pages[pages.length - 1]);

  // 2. Borderline color pages (0.3%..25% color coverage — prime false-positive candidates)
  const borderlineColor = pages
    .filter((p) => !chosen.has(p.pageNumber) && p.detectedColorPct >= 0.3 && p.detectedColorPct <= 25)
    .sort((a, b) => {
      // Prioritize pages currently flagged as color_low with low color %
      const aScore = a.detectedTier !== 'bw' ? a.detectedColorPct : a.detectedColorPct + 30;
      const bScore = b.detectedTier !== 'bw' ? b.detectedColorPct : b.detectedColorPct + 30;
      return aScore - bScore;
    });
  for (const pg of borderlineColor.slice(0, 4)) {
    addPage(pg);
  }

  // 3. Suspected near-blank pages
  const nearBlank = pages
    .filter((p) => !chosen.has(p.pageNumber) && p.inkDensityPct < 1.2)
    .sort((a, b) => a.inkDensityPct - b.inkDensityPct);
  for (const pg of nearBlank.slice(0, 2)) {
    addPage(pg);
  }

  // 4. For image/scanned files or remaining color pages, prioritize non-BW pages
  if (fileType === 'image' || chosen.size < maxPages) {
    const colorPages = pages.filter(
      (p) => !chosen.has(p.pageNumber) && p.detectedTier !== 'bw'
    );
    if (colorPages.length > 0) {
      const step = Math.max(1, Math.floor(colorPages.length / 2));
      for (let i = 0; i < colorPages.length && chosen.size < maxPages - 1; i += step) {
        addPage(colorPages[i]);
      }
    }
  }

  // 5. Fill remaining slots evenly across the whole document
  const remainingSlots = maxPages - chosen.size;
  if (remainingSlots > 0) {
    const unchosen = pages.filter((p) => !chosen.has(p.pageNumber));
    const stride = unchosen.length / remainingSlots;
    for (let i = 0; i < remainingSlots; i += 1) {
      const idx = Math.min(unchosen.length - 1, Math.floor(i * stride));
      addPage(unchosen[idx]);
    }
  }

  return Array.from(chosen.values()).sort((a, b) => a.pageNumber - b.pageNumber);
}

/**
 * Downscales a page preview/thumbnail data URL to a compact JPEG base64 string
 * suitable for fast Vercel serverless payloads (~25-45 KB per page).
 */
export async function compressDataUrlForAi(
  dataUrl: string,
  maxWidth = 512,
  quality = 0.65
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    return '';
  }

  const renderCanvas = (img: HTMLImageElement, targetMaxW: number, q: number): string => {
    const natW = Math.max(1, img.naturalWidth || img.width || 1);
    const natH = Math.max(1, img.naturalHeight || img.height || 1);
    const scale = natW > targetMaxW ? targetMaxW / natW : 1;
    const width = Math.max(1, Math.round(natW * scale));
    const height = Math.max(1, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    // Paint white background so transparent PNGs/PDF pages don't turn black in JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const out = canvas.toDataURL('image/jpeg', q);
    return out.replace(/^data:image\/jpeg;base64,/, '');
  };

  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => resolve(null);
    el.src = dataUrl;
  });

  if (!img) return '';

  let b64 = renderCanvas(img, maxWidth, quality);
  if (b64.length > MAX_SINGLE_IMAGE_B64) {
    b64 = renderCanvas(img, 384, 0.48);
  }
  if (b64.length > MAX_SINGLE_IMAGE_B64) {
    b64 = renderCanvas(img, 300, 0.4);
  }
  return b64;
}

export async function fetchPrintAiQuota(idToken: string): Promise<FetchPrintAiQuotaResult> {
  try {
    const res = await fetch('/api/print-calculator/ai-quota', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({}),
    });
    const data = (await res.json().catch(() => ({}))) as FetchPrintAiQuotaResult;
    if (!res.ok) {
      return {
        ok: false,
        error: data.error || 'Gagal memeriksa kuota Analisis AI.',
      };
    }
    return data;
  } catch {
    return {
      ok: false,
      error: 'Tidak dapat terhubung ke layanan pengecekan kuota AI.',
    };
  }
}

export async function requestPrintAiAnalysis(params: {
  idToken: string;
  file: CartFileItem;
  activeProfile: PrintPriceProfile;
}): Promise<RequestPrintAiAnalysisResult> {
  const { idToken, file, activeProfile } = params;
  if (!file.pages.length) {
    return { ok: false, error: 'Dokumen belum memiliki halaman yang dapat dianalisis.' };
  }

  const sampled = selectPriorityPagesForAi(file.pages, file.fileType, MAX_SAMPLED_PAGES);

  const encodedPages = await Promise.all(
    sampled.map(async (pg) => {
      const sourceUrl = pg.previewDataUrl || pg.thumbnailDataUrl;
      const imageBase64 = await compressDataUrlForAi(sourceUrl, 512, 0.65);
      return {
        pageNumber: pg.pageNumber,
        detectedColorPct: pg.detectedColorPct,
        inkDensityPct: pg.inkDensityPct,
        detectedTier: getEffectivePageTier(pg, activeProfile.colorSettings),
        paperName: pg.paperName || file.detectedPaperName || 'A4',
        orientation: pg.orientation || 'Portrait',
        imageBase64,
      };
    })
  );

  const validPages = encodedPages.filter((p) => p.imageBase64.length > 0);
  if (validPages.length === 0) {
    return {
      ok: false,
      error: 'Gagal menyiapkan pratinjau halaman untuk dikirim ke AI.',
    };
  }

  const payload = {
    fileName: file.fileName,
    fileType: file.fileType,
    totalPages: file.pages.length,
    detectedPaperName: file.detectedPaperName || 'A4',
    pages: validPages,
    shopOptions: {
      paperTypes: activeProfile.paperTypes.map((p) => ({
        id: p.id,
        name: p.name,
        sizeLabel: p.sizeLabel,
      })),
      coverOptions: activeProfile.coverOptions.map((c) => ({
        id: c.id,
        name: c.name,
      })),
      finishingOptions: activeProfile.finishingOptions.map((f) => ({
        id: f.id,
        name: f.name,
      })),
    },
  };

  try {
    const res = await fetch('/api/print-calculator/ai-analyze', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });

    const data = (await res.json().catch(() => ({}))) as RequestPrintAiAnalysisResult;
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        code: data.code,
        quota: data.quota,
        error: data.error || 'Analisis dokumen AI gagal diproses.',
      };
    }

    return data;
  } catch {
    return {
      ok: false,
      code: 'server_error',
      error: 'Koneksi ke layanan Analisis AI terputus. Kuota Anda tidak dipotong; silakan coba lagi.',
    };
  }
}

// ============================================================================
// SELECTIVE APPLY, APPLY ALL, UNDO SNAPSHOT & SAVINGS ESTIMATORS
// ============================================================================

export function getEmptyAiAppliedFlags(): AiAppliedFlags {
  return {
    colorPageNumbers: [],
    blankPageNumbers: [],
    printRecommendationApplied: false,
    spkNoteApplied: false,
  };
}

export function hasAnyAiApplied(flags?: AiAppliedFlags): boolean {
  if (!flags) return false;
  return (
    flags.colorPageNumbers.length > 0 ||
    flags.blankPageNumbers.length > 0 ||
    flags.printRecommendationApplied ||
    flags.spkNoteApplied
  );
}

export function captureAiSnapshotIfNeeded(file: CartFileItem): AiAppliedSnapshot {
  if (file.aiAppliedSnapshot) {
    return file.aiAppliedSnapshot;
  }
  return {
    pages: file.pages.map((p) => ({
      pageNumber: p.pageNumber,
      manualTierOverride: p.manualTierOverride,
      included: p.included,
    })),
    paperTypeId: file.paperTypeId,
    sideMode: file.sideMode,
    printQualityId: file.printQualityId,
    nupLayoutId: file.nupLayoutId,
    coverOptionId: file.coverOptionId,
    finishingIds: [...file.finishingIds],
    aiOperatorNote: file.aiOperatorNote,
  };
}

/**
 * Estimates Rupiah savings (positive = cheaper, negative = more expensive)
 * when applying a single AI color suggestion on `file`.
 */
export function estimateColorSuggestionSavingsIdr(
  file: CartFileItem,
  profile: PrintPriceProfile,
  suggestion: AiColorSuggestion
): number {
  const paper =
    profile.paperTypes.find((p) => p.id === file.paperTypeId) ?? profile.paperTypes[0];
  if (!paper) return 0;

  const effectiveSide = file.nupLayoutId === 'booklet' ? 'duplex' : file.sideMode;
  const rates = effectiveSide === 'duplex' ? paper.duplex : paper.simplex;
  const copies = Math.max(1, Math.floor(file.copies || 1));

  const currentRate = rates[suggestion.currentTier] ?? 0;
  const suggestedRate = rates[suggestion.suggestedTier] ?? 0;
  return Math.round((currentRate - suggestedRate) * copies);
}

export function estimateAllColorSuggestionsSavingsIdr(
  file: CartFileItem,
  profile: PrintPriceProfile
): number {
  const suggestions = file.aiAnalysis?.colorSuggestions ?? [];
  return suggestions.reduce(
    (sum, s) => sum + estimateColorSuggestionSavingsIdr(file, profile, s),
    0
  );
}

export function toggleColorSuggestionForPage(
  file: CartFileItem,
  pageNumber: number
): CartFileItem {
  const analysis = file.aiAnalysis;
  if (!analysis) return file;
  const suggestion = analysis.colorSuggestions.find((s) => s.pageNumber === pageNumber);
  if (!suggestion) return file;

  const snapshot = captureAiSnapshotIfNeeded(file);
  const currentFlags = file.aiAppliedFlags ?? getEmptyAiAppliedFlags();
  const alreadyApplied = currentFlags.colorPageNumbers.includes(pageNumber);

  const origPage = snapshot.pages.find((p) => p.pageNumber === pageNumber);
  const nextPages = file.pages.map((p) => {
    if (p.pageNumber !== pageNumber) return p;
    return {
      ...p,
      manualTierOverride: alreadyApplied
        ? origPage?.manualTierOverride ?? null
        : suggestion.suggestedTier,
    };
  });

  const nextColorPages = alreadyApplied
    ? currentFlags.colorPageNumbers.filter((n) => n !== pageNumber)
    : Array.from(new Set([...currentFlags.colorPageNumbers, pageNumber])).sort((a, b) => a - b);

  const nextFlags: AiAppliedFlags = {
    ...currentFlags,
    colorPageNumbers: nextColorPages,
  };

  return {
    ...file,
    pages: nextPages,
    aiAppliedSnapshot: hasAnyAiApplied(nextFlags) ? snapshot : undefined,
    aiAppliedFlags: nextFlags,
  };
}

export function applyAllColorSuggestions(file: CartFileItem): CartFileItem {
  const analysis = file.aiAnalysis;
  if (!analysis || analysis.colorSuggestions.length === 0) return file;

  const snapshot = captureAiSnapshotIfNeeded(file);
  const currentFlags = file.aiAppliedFlags ?? getEmptyAiAppliedFlags();
  const suggestionMap = new Map(
    analysis.colorSuggestions.map((s) => [s.pageNumber, s.suggestedTier])
  );

  const nextPages = file.pages.map((p) => {
    const suggested = suggestionMap.get(p.pageNumber);
    if (!suggested) return p;
    return { ...p, manualTierOverride: suggested };
  });

  const nextFlags: AiAppliedFlags = {
    ...currentFlags,
    colorPageNumbers: analysis.colorSuggestions.map((s) => s.pageNumber).sort((a, b) => a - b),
  };

  return {
    ...file,
    pages: nextPages,
    aiAppliedSnapshot: snapshot,
    aiAppliedFlags: nextFlags,
  };
}

export function applyBlankPageExclusions(
  file: CartFileItem,
  targetPageNumbers?: number[]
): CartFileItem {
  const analysis = file.aiAnalysis;
  if (!analysis) return file;
  const blanks = targetPageNumbers ?? analysis.blankPageNumbers;
  if (blanks.length === 0) return file;

  const snapshot = captureAiSnapshotIfNeeded(file);
  const currentFlags = file.aiAppliedFlags ?? getEmptyAiAppliedFlags();

  // Safety guard: never exclude every single page of a document
  const blankSet = new Set(blanks);
  const wouldRemainIncluded = file.pages.filter(
    (p) => p.included && !blankSet.has(p.pageNumber)
  ).length;
  if (wouldRemainIncluded === 0) {
    return file;
  }

  const nextPages = file.pages.map((p) =>
    blankSet.has(p.pageNumber) ? { ...p, included: false } : p
  );

  const nextFlags: AiAppliedFlags = {
    ...currentFlags,
    blankPageNumbers: Array.from(new Set([...currentFlags.blankPageNumbers, ...blanks])).sort(
      (a, b) => a - b
    ),
  };

  return {
    ...file,
    pages: nextPages,
    aiAppliedSnapshot: snapshot,
    aiAppliedFlags: nextFlags,
  };
}

export function applyPrintRecommendation(
  file: CartFileItem,
  profile: PrintPriceProfile
): CartFileItem {
  const analysis = file.aiAnalysis;
  if (!analysis) return file;
  const rec = analysis.printRecommendation;

  const snapshot = captureAiSnapshotIfNeeded(file);
  const currentFlags = file.aiAppliedFlags ?? getEmptyAiAppliedFlags();

  const validPaperId =
    rec.paperTypeId && profile.paperTypes.some((p) => p.id === rec.paperTypeId)
      ? rec.paperTypeId
      : file.paperTypeId;
  const validQualityId =
    rec.printQualityId && profile.printQualityOptions.some((q) => q.id === rec.printQualityId)
      ? rec.printQualityId
      : file.printQualityId;
  const validNupId =
    rec.nupLayoutId && profile.nupOptions.some((n) => n.id === rec.nupLayoutId)
      ? rec.nupLayoutId
      : file.nupLayoutId;
  const validCoverId =
    rec.coverOptionId && profile.coverOptions.some((c) => c.id === rec.coverOptionId)
      ? rec.coverOptionId
      : file.coverOptionId;
  const validFinishingIds = rec.finishingIds.filter((fid) =>
    profile.finishingOptions.some((f) => f.id === fid)
  );

  return {
    ...file,
    paperTypeId: validPaperId,
    sideMode: rec.sideMode ?? file.sideMode,
    printQualityId: validQualityId,
    nupLayoutId: validNupId,
    coverOptionId: validCoverId,
    finishingIds:
      validFinishingIds.length > 0
        ? Array.from(new Set([...file.finishingIds, ...validFinishingIds]))
        : file.finishingIds,
    aiAppliedSnapshot: snapshot,
    aiAppliedFlags: {
      ...currentFlags,
      printRecommendationApplied: true,
    },
  };
}

export function applySpkOperatorNote(file: CartFileItem): CartFileItem {
  const analysis = file.aiAnalysis;
  if (!analysis || !analysis.spkOperatorNote.trim()) return file;

  const snapshot = captureAiSnapshotIfNeeded(file);
  const currentFlags = file.aiAppliedFlags ?? getEmptyAiAppliedFlags();

  return {
    ...file,
    aiOperatorNote: analysis.spkOperatorNote.trim(),
    aiAppliedSnapshot: snapshot,
    aiAppliedFlags: {
      ...currentFlags,
      spkNoteApplied: true,
    },
  };
}

export function applyAllAiSuggestions(
  file: CartFileItem,
  profile: PrintPriceProfile
): CartFileItem {
  let next = file;
  next = applyAllColorSuggestions(next);
  next = applyBlankPageExclusions(next);
  next = applyPrintRecommendation(next, profile);
  next = applySpkOperatorNote(next);
  return next;
}

export function revertAiChanges(file: CartFileItem): CartFileItem {
  const snapshot = file.aiAppliedSnapshot;
  if (!snapshot) return file;

  const snapPageMap = new Map(snapshot.pages.map((p) => [p.pageNumber, p]));
  const restoredPages = file.pages.map((p) => {
    const snap = snapPageMap.get(p.pageNumber);
    if (!snap) return p;
    return {
      ...p,
      manualTierOverride: snap.manualTierOverride,
      included: snap.included,
    };
  });

  return {
    ...file,
    pages: restoredPages,
    paperTypeId: snapshot.paperTypeId,
    sideMode: snapshot.sideMode,
    printQualityId: snapshot.printQualityId,
    nupLayoutId: snapshot.nupLayoutId,
    coverOptionId: snapshot.coverOptionId,
    finishingIds: [...snapshot.finishingIds],
    aiOperatorNote: snapshot.aiOperatorNote,
    aiAppliedSnapshot: undefined,
    aiAppliedFlags: getEmptyAiAppliedFlags(),
  };
}
