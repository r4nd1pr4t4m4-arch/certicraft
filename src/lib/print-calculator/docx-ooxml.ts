import JSZip from 'jszip';
import type {
  DocxMarginsMm,
  DocxPaperOverride,
  PaperTypeConfig,
} from './types';

// OOXML twips conversion constants (1 inch = 1440 twips = 25.4 mm = 96 CSS px)
const TWIPS_PER_MM = 1440 / 25.4;
const PX_PER_MM = 96 / 25.4;

export interface DocxSectionGeometry {
  widthMm: number;
  heightMm: number;
  widthPx: number;
  heightPx: number;
  orientation: 'portrait' | 'landscape';
  paperName: string;
  marginsMm: DocxMarginsMm;
  marginsPx: { top: number; right: number; bottom: number; left: number };
}

export interface DocxOoxmlMetadata {
  wordReportedPages: number | null;
  sourceApplication: string;
  primaryGeometry: DocxSectionGeometry;
  hasWordRenderedBreaks: boolean;
  explicitBreakCount: number;
  usedFonts: string[];
  missingFonts: string[];
}

interface PaperPresetSpec {
  name: string;
  shortW: number; // mm
  longH: number; // mm
}

const KNOWN_PAPERS: PaperPresetSpec[] = [
  { name: 'A4', shortW: 210, longH: 297 },
  { name: 'F4 / Folio', shortW: 215, longH: 330 },
  { name: 'Letter', shortW: 215.9, longH: 279.4 },
  { name: 'Legal', shortW: 215.9, longH: 355.6 },
  { name: 'A5', shortW: 148, longH: 210 },
  { name: 'A3', shortW: 297, longH: 420 },
  { name: 'B5', shortW: 176, longH: 250 },
];

export const PAPER_OVERRIDE_PRESETS: Record<
  Exclude<DocxPaperOverride, 'auto'>,
  { name: string; widthMm: number; heightMm: number }
> = {
  a4: { name: 'A4', widthMm: 210, heightMm: 297 },
  f4: { name: 'F4 / Folio', widthMm: 215, heightMm: 330 },
  letter: { name: 'Letter', widthMm: 215.9, heightMm: 279.4 },
  legal: { name: 'Legal', widthMm: 215.9, heightMm: 355.6 },
  a5: { name: 'A5', widthMm: 148, heightMm: 210 },
  a3: { name: 'A3', widthMm: 297, heightMm: 420 },
};

export function identifyPaperName(widthMm: number, heightMm: number): string {
  const shortSide = Math.min(widthMm, heightMm);
  const longSide = Math.max(widthMm, heightMm);

  for (const preset of KNOWN_PAPERS) {
    if (
      Math.abs(shortSide - preset.shortW) <= 5 &&
      Math.abs(longSide - preset.longH) <= 6
    ) {
      return preset.name;
    }
  }
  return 'Kustom';
}

export function resolveEffectiveGeometry(
  original: DocxSectionGeometry,
  override: DocxPaperOverride
): DocxSectionGeometry {
  if (override === 'auto') return original;
  const spec = PAPER_OVERRIDE_PRESETS[override];
  const isLandscape = original.orientation === 'landscape';
  const widthMm = Math.round((isLandscape ? spec.heightMm : spec.widthMm) * 10) / 10;
  const heightMm = Math.round((isLandscape ? spec.widthMm : spec.heightMm) * 10) / 10;

  return {
    ...original,
    widthMm,
    heightMm,
    widthPx: Math.round(widthMm * PX_PER_MM),
    heightPx: Math.round(heightMm * PX_PER_MM),
    paperName: spec.name,
  };
}

export function matchProfilePaperTypeId(
  detectedPaperName: string,
  paperTypes: PaperTypeConfig[]
): string | null {
  if (paperTypes.length === 0) return null;
  const target = detectedPaperName.toLowerCase();
  const token = target.includes('f4') || target.includes('folio')
    ? 'f4'
    : target.includes('a3')
      ? 'a3'
      : target.includes('a4')
        ? 'a4'
        : target.includes('letter')
          ? 'letter'
          : target.includes('legal')
            ? 'legal'
            : target.includes('a5')
              ? 'a5'
              : '';

  if (!token) return null;
  const found = paperTypes.find(
    (p) =>
      p.sizeLabel.toLowerCase().includes(token) ||
      p.name.toLowerCase().includes(token)
  );
  return found?.id ?? null;
}

function twipsToMm(twips: number): number {
  return Math.round((twips / TWIPS_PER_MM) * 10) / 10;
}

function mmToPx(mm: number): number {
  return Math.round(mm * PX_PER_MM);
}

function parseAttrNumber(tag: string, attrName: string): number | null {
  const re = new RegExp(`(?:\\b|:)${attrName}\\s*=\\s*"(\\d+)"`, 'i');
  const m = re.exec(tag);
  if (!m?.[1]) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

function defaultA4Geometry(): DocxSectionGeometry {
  const marginsMm: DocxMarginsMm = { top: 25.4, right: 25.4, bottom: 25.4, left: 25.4 };
  return {
    widthMm: 210,
    heightMm: 297,
    widthPx: mmToPx(210),
    heightPx: mmToPx(297),
    orientation: 'portrait',
    paperName: 'A4',
    marginsMm,
    marginsPx: {
      top: mmToPx(marginsMm.top),
      right: mmToPx(marginsMm.right),
      bottom: mmToPx(marginsMm.bottom),
      left: mmToPx(marginsMm.left),
    },
  };
}

const IGNORED_FONT_PATTERNS = /^(symbol|wingdings|webdings|marlett|ms gothic|ms mincho|batang|gulim|simsun|mingliu|mangal|vrinda|estrangelo|latha|tunga|kartika|shruti|gautami|raavi|cordia|angsana|browallia|dillenia|eucrosia|freesia|irisupc|jasmineupc|kodchiangupc|lilyupc|dokchampa|nyala|plantagenet|sylfaen|iskoola|kalinga|leelawadee|meiryo|malgun|simhei|kaiti|fangsong|pmingliu|dfkai|daunpenh|moolboran|khmer|lao|mv boli|uighur|arabic|simplified arabic|traditional arabic|andale|courier)/i;

/**
 * Reliable browser font installation check using canvas text width comparison
 * against 3 generic fallback families (monospace, sans-serif, serif).
 */
export function isFontInstalledInBrowser(fontName: string): boolean {
  if (typeof document === 'undefined') return true;
  const cleanName = fontName.replace(/['"]/g, '').trim();
  if (!cleanName) return true;

  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return true;

    const sampleText = 'mmmmmmmmmmlli1234567890WWWWW@#%';
    const fontSize = '48px';
    const baseFamilies = ['monospace', 'sans-serif', 'serif'] as const;

    for (const base of baseFamilies) {
      ctx.font = `${fontSize} ${base}`;
      const baseWidth = ctx.measureText(sampleText).width;

      ctx.font = `${fontSize} "${cleanName}", ${base}`;
      const testWidth = ctx.measureText(sampleText).width;

      if (Math.abs(testWidth - baseWidth) > 0.5) {
        return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}

export async function inspectDocxOoxml(buffer: ArrayBuffer): Promise<DocxOoxmlMetadata> {
  const zip = await JSZip.loadAsync(buffer);

  // 1. Parse docProps/app.xml for <Pages> and <Application>
  let wordReportedPages: number | null = null;
  let sourceApplication = '';
  const appXmlFile = zip.file('docProps/app.xml');
  if (appXmlFile) {
    try {
      const appXml = await appXmlFile.async('text');
      const pagesMatch = /<Pages>\s*(\d+)\s*<\/Pages>/i.exec(appXml);
      if (pagesMatch?.[1]) {
        const parsed = Number(pagesMatch[1]);
        if (Number.isFinite(parsed) && parsed > 0 && parsed <= 10000) {
          wordReportedPages = parsed;
        }
      }
      const appMatch = /<Application>([^<]+)<\/Application>/i.exec(appXml);
      if (appMatch?.[1]) {
        sourceApplication = appMatch[1].trim();
      }
    } catch {
      // Non-fatal
    }
  }

  // 2. Parse word/document.xml for pgSz, pgMar, breaks, and used fonts
  const docXmlFile = zip.file('word/document.xml');
  let primaryGeometry = defaultA4Geometry();
  let hasWordRenderedBreaks = false;
  let explicitBreakCount = 0;
  const fontFreq = new Map<string, number>();

  const recordFont = (name: string | undefined, weight = 1) => {
    if (!name) return;
    const clean = name.trim();
    if (!clean || clean.length > 60) return;
    if (IGNORED_FONT_PATTERNS.test(clean)) return;
    fontFreq.set(clean, (fontFreq.get(clean) ?? 0) + weight);
  };

  if (docXmlFile) {
    const docXml = await docXmlFile.async('text');

    // Last sectPr in document.xml is typically the primary body section in Word
    const sectPrMatches = docXml.match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/gi) ?? [];
    const targetSectPr = sectPrMatches[sectPrMatches.length - 1] ?? '';

    if (targetSectPr) {
      const pgSzMatch = /<w:pgSz\b[^>]*\/?>/i.exec(targetSectPr);
      const pgMarMatch = /<w:pgMar\b[^>]*\/?>/i.exec(targetSectPr);

      let widthTwips = 11906; // A4 default
      let heightTwips = 16838;
      let orient: 'portrait' | 'landscape' = 'portrait';

      if (pgSzMatch?.[0]) {
        const w = parseAttrNumber(pgSzMatch[0], 'w');
        const h = parseAttrNumber(pgSzMatch[0], 'h');
        if (w && h && w >= 2000 && h >= 2000) {
          widthTwips = w;
          heightTwips = h;
        }
        if (/w:orient="landscape"/i.test(pgSzMatch[0]) || widthTwips > heightTwips) {
          orient = 'landscape';
        }
      }

      const topTwips = (pgMarMatch?.[0] && parseAttrNumber(pgMarMatch[0], 'top')) || 1440;
      const rightTwips = (pgMarMatch?.[0] && parseAttrNumber(pgMarMatch[0], 'right')) || 1440;
      const bottomTwips = (pgMarMatch?.[0] && parseAttrNumber(pgMarMatch[0], 'bottom')) || 1440;
      const leftTwips = (pgMarMatch?.[0] && parseAttrNumber(pgMarMatch[0], 'left')) || 1440;

      const widthMm = twipsToMm(widthTwips);
      const heightMm = twipsToMm(heightTwips);
      const marginsMm: DocxMarginsMm = {
        top: Math.max(5, Math.min(80, twipsToMm(topTwips))),
        right: Math.max(5, Math.min(80, twipsToMm(rightTwips))),
        bottom: Math.max(5, Math.min(80, twipsToMm(bottomTwips))),
        left: Math.max(5, Math.min(80, twipsToMm(leftTwips))),
      };

      primaryGeometry = {
        widthMm,
        heightMm,
        widthPx: mmToPx(widthMm),
        heightPx: mmToPx(heightMm),
        orientation: orient,
        paperName: identifyPaperName(widthMm, heightMm),
        marginsMm,
        marginsPx: {
          top: mmToPx(marginsMm.top),
          right: mmToPx(marginsMm.right),
          bottom: mmToPx(marginsMm.bottom),
          left: mmToPx(marginsMm.left),
        },
      };
    }

    const lastRenderedBreaks = docXml.match(/<w:lastRenderedPageBreak\b[^>]*\/?>/gi) ?? [];
    hasWordRenderedBreaks = lastRenderedBreaks.length > 0;

    const hardBreaks = docXml.match(/<w:br\b[^>]*w:type="page"[^>]*\/?>/gi) ?? [];
    const pageBreakBefore = docXml.match(/<w:pageBreakBefore(?:\s*\/?>|\s+w:val="(?:1|true|on)")/gi) ?? [];
    explicitBreakCount = hardBreaks.length + pageBreakBefore.length + Math.max(0, sectPrMatches.length - 1);

    // Extract fonts referenced directly in document.xml
    const rFontRegex = /<w:rFonts\b[^>]*?(?:w:ascii|w:hAnsi)="([^"]+)"/gi;
    let m: RegExpExecArray | null;
    while ((m = rFontRegex.exec(docXml)) !== null) {
      recordFont(m[1], 2);
    }
  }

  // 3. Extract default fonts from styles.xml and theme1.xml
  const stylesXmlFile = zip.file('word/styles.xml');
  if (stylesXmlFile) {
    try {
      const stylesXml = await stylesXmlFile.async('text');
      const rFontRegex = /<w:rFonts\b[^>]*?(?:w:ascii|w:hAnsi)="([^"]+)"/gi;
      let m: RegExpExecArray | null;
      while ((m = rFontRegex.exec(stylesXml)) !== null) {
        recordFont(m[1], 3);
      }
    } catch {
      // Ignore
    }
  }

  const themeXmlFile = zip.file('word/theme/theme1.xml');
  if (themeXmlFile) {
    try {
      const themeXml = await themeXmlFile.async('text');
      const latinRegex = /<a:latin\b[^>]*typeface="([^"]+)"/gi;
      let m: RegExpExecArray | null;
      while ((m = latinRegex.exec(themeXml)) !== null) {
        recordFont(m[1], 4);
      }
    } catch {
      // Ignore
    }
  }

  const usedFonts = Array.from(fontFreq.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([font]) => font)
    .slice(0, 6);

  const missingFonts = usedFonts.filter((font) => !isFontInstalledInBrowser(font));

  return {
    wordReportedPages,
    sourceApplication,
    primaryGeometry,
    hasWordRenderedBreaks,
    explicitBreakCount,
    usedFonts,
    missingFonts,
  };
}
