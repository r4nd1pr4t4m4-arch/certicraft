import { generateExtendedFrameSvg } from './frame-svgs-extra';

export type FrameCategory = 'klasik' | 'modern' | 'akademik' | 'islami' | 'nusantara';

export interface FrameCategoryDef {
  id: 'all' | FrameCategory;
  label: string;
}

export const FRAME_CATEGORIES: FrameCategoryDef[] = [
  { id: 'all', label: 'Semua' },
  { id: 'klasik', label: 'Klasik' },
  { id: 'modern', label: 'Modern' },
  { id: 'akademik', label: 'Akademik' },
  { id: 'islami', label: 'Islami' },
  { id: 'nusantara', label: 'Nusantara' },
];

export interface BuiltInFrameDef {
  id: string;
  name: string;
  description: string;
  category: FrameCategory;
  keywords: string[];
  defaultAccent: string;
  defaultBg: string;
}

export const BUILT_IN_FRAMES: BuiltInFrameDef[] = [
  // === KLASIK (4) ===
  {
    id: 'classic-gold',
    name: 'Klasik Ornamen',
    description: 'Garis ganda formal dengan ornamen sudut elegan',
    category: 'klasik',
    keywords: ['klasik', 'emas', 'formal', 'sudut', 'piagam'],
    defaultAccent: '#B48A3E',
    defaultBg: '#FDFBF7',
  },
  {
    id: 'victorian-filigree',
    name: 'Filigree Victoria',
    description: 'Lengkungan sudut klasik bernuansa mewah dan halus',
    category: 'klasik',
    keywords: ['victoria', 'filigree', 'klasik', 'emas', 'lengkung'],
    defaultAccent: '#A67C37',
    defaultBg: '#FDFBF6',
  },
  {
    id: 'royal-double-gold',
    name: 'Emas Ganda Mewah',
    description: 'Bingkai tebal berlapis dengan aksen permata di setiap sudut',
    category: 'klasik',
    keywords: ['royal', 'emas', 'ganda', 'mewah', 'tebal'],
    defaultAccent: '#9A6F28',
    defaultBg: '#FCF9F2',
  },
  {
    id: 'baroque-corner-frame',
    name: 'Sudut Baroque',
    description: 'Sudut ornamental lembut dengan garis dalam tipis',
    category: 'klasik',
    keywords: ['baroque', 'sudut', 'halus', 'klasik', 'elegan'],
    defaultAccent: '#8C6239',
    defaultBg: '#FEFCF8',
  },

  // === MODERN (4) ===
  {
    id: 'modern-ribbon',
    name: 'Pita Geometris',
    description: 'Aksen blok sudut tegas bergaya studio modern',
    category: 'modern',
    keywords: ['modern', 'pita', 'geometris', 'studio', 'biru'],
    defaultAccent: '#1D4ED8',
    defaultBg: '#FFFFFF',
  },
  {
    id: 'minimal-editorial',
    name: 'Editorial Minimalis',
    description: 'Garis arsitektural bersih dengan bilah aksen',
    category: 'modern',
    keywords: ['minimalis', 'editorial', 'bersih', 'modern', 'bilah'],
    defaultAccent: '#0F766E',
    defaultBg: '#FFFFFF',
  },
  {
    id: 'diagonal-contrast',
    name: 'Sudut Diagonal',
    description: 'Potongan diagonal kontras berlapis untuk acara kreatif',
    category: 'modern',
    keywords: ['diagonal', 'kontras', 'modern', 'kreatif', 'seminar'],
    defaultAccent: '#4F46E5',
    defaultBg: '#FFFFFF',
  },
  {
    id: 'architectural-thin',
    name: 'Arsitektural Tipis',
    description: 'Bingkai garis siku presisi dengan aksen samping modern',
    category: 'modern',
    keywords: ['arsitektural', 'tipis', 'siku', 'minimalis', 'korporat'],
    defaultAccent: '#334155',
    defaultBg: '#FFFFFF',
  },

  // === AKADEMIK (4) ===
  {
    id: 'academic-seal',
    name: 'Akademik Resmi',
    description: 'Bingkai ganda simetris dengan motif berlian',
    category: 'akademik',
    keywords: ['akademik', 'resmi', 'kampus', 'simetris', 'berlian'],
    defaultAccent: '#1E3A5F',
    defaultBg: '#FAF9F5',
  },
  {
    id: 'diploma-double-border',
    name: 'Diploma Rangkap',
    description: 'Garis rangkap empat lapis bergaya ijazah dan wisuda',
    category: 'akademik',
    keywords: ['diploma', 'ijazah', 'wisuda', 'rangkap', 'universitas'],
    defaultAccent: '#1E3A5F',
    defaultBg: '#FCFBF7',
  },
  {
    id: 'faculty-crest-frame',
    name: 'Lencana Fakultas',
    description: 'Bingkai formal dengan mahkota tengah atas dan bawah',
    category: 'akademik',
    keywords: ['fakultas', 'lencana', 'kampus', 'sekolah', 'akademik'],
    defaultAccent: '#14532D',
    defaultBg: '#FAFAF7',
  },
  {
    id: 'competency-frame',
    name: 'Sertifikat Kompetensi',
    description: 'Bilah aksen vertikal kiri bergaya pelatihan & BNSP',
    category: 'akademik',
    keywords: ['kompetensi', 'pelatihan', 'workshop', 'bnsp', 'formal'],
    defaultAccent: '#1E40AF',
    defaultBg: '#FFFFFF',
  },

  // === ISLAMI (4) ===
  {
    id: 'islamic-dome-corners',
    name: 'Sudut Kubah Islami',
    description: 'Ornamen sudut lengkung kubah dan bintang delapan',
    category: 'islami',
    keywords: ['islami', 'kubah', 'arabesque', 'sudut', 'bintang'],
    defaultAccent: '#0F766E',
    defaultBg: '#FBFCFA',
  },
  {
    id: 'rub-el-hizb-border',
    name: 'Pola Rub El Hizb',
    description: 'Tepian bermotif bintang delapan klasik Timur Tengah',
    category: 'islami',
    keywords: ['islami', 'rub el hizb', 'bintang', 'tepi', 'tahfidz'],
    defaultAccent: '#047857',
    defaultBg: '#FCFDFB',
  },
  {
    id: 'middle-east-lattice',
    name: 'Kisi Geometris',
    description: 'Pita kisi berlian simetris di sisi atas dan bawah',
    category: 'islami',
    keywords: ['islami', 'kisi', 'geometris', 'timur tengah', 'acara'],
    defaultAccent: '#0F766E',
    defaultBg: '#FFFFFF',
  },
  {
    id: 'mihrab-arch-frame',
    name: 'Lengkung Mihrab',
    description: 'Bingkai membulat elegan dengan aksen lengkung mihrab atas',
    category: 'islami',
    keywords: ['islami', 'mihrab', 'lengkung', 'masjid', 'kajian'],
    defaultAccent: '#065F46',
    defaultBg: '#FCFBF7',
  },

  // === NUSANTARA (4) ===
  {
    id: 'batik-nusantara',
    name: 'Geometris Nusantara',
    description: 'Bingkai pola tenun kawung geometris Indonesia',
    category: 'nusantara',
    keywords: ['batik', 'kawung', 'nusantara', 'indonesia', 'tradisional'],
    defaultAccent: '#7C2D12',
    defaultBg: '#FEFDF9',
  },
  {
    id: 'parang-diagonal-border',
    name: 'Parang Diagonal',
    description: 'Tepian motif parang modern untuk acara kebudayaan',
    category: 'nusantara',
    keywords: ['parang', 'batik', 'jawa', 'nusantara', 'diagonal'],
    defaultAccent: '#78350F',
    defaultBg: '#FEFDF8',
  },
  {
    id: 'mega-mendung-edge',
    name: 'Mega Mendung Tepi',
    description: 'Aksen awan mega mendung Cirebon di tepi atas dan bawah',
    category: 'nusantara',
    keywords: ['mega mendung', 'cirebon', 'batik', 'awan', 'nusantara'],
    defaultAccent: '#1D4ED8',
    defaultBg: '#FFFFFF',
  },
  {
    id: 'songket-diamond-border',
    name: 'Tenun Songket',
    description: 'Tepian berlian songket dengan blok sudut kontras',
    category: 'nusantara',
    keywords: ['songket', 'tenun', 'melayu', 'berlian', 'nusantara'],
    defaultAccent: '#92400E',
    defaultBg: '#FEFBF4',
  },
];

function escapeXmlAttr(value: string): string {
  return value.replace(/[^#a-zA-Z0-9(),.\s%-]/g, '');
}

export function generateFrameSvg(
  frameId: string,
  width: number,
  height: number,
  accentColor: string,
  bgColor: string
): string {
  const accent = escapeXmlAttr(accentColor || '#B48A3E');
  const bg = escapeXmlAttr(bgColor || '#FFFFFF');
  const m = Math.round(Math.min(width, height) * 0.045);
  const innerM = m + 12;

  switch (frameId) {
    case 'classic-gold': {
      const c = 52;
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
        <rect width="${width}" height="${height}" fill="${bg}" />
        <rect x="${m}" y="${m}" width="${width - m * 2}" height="${height - m * 2}" fill="none" stroke="${accent}" stroke-width="4" />
        <rect x="${innerM}" y="${innerM}" width="${width - innerM * 2}" height="${height - innerM * 2}" fill="none" stroke="${accent}" stroke-width="1.2" opacity="0.7" />
        <g stroke="${accent}" fill="none" stroke-width="2.2">
          <path d="M ${innerM} ${innerM + c} L ${innerM + c} ${innerM + c} L ${innerM + c} ${innerM}" />
          <path d="M ${width - innerM} ${innerM + c} L ${width - innerM - c} ${innerM + c} L ${width - innerM - c} ${innerM}" />
          <path d="M ${innerM} ${height - innerM - c} L ${innerM + c} ${height - innerM - c} L ${innerM + c} ${height - innerM}" />
          <path d="M ${width - innerM} ${height - innerM - c} L ${width - innerM - c} ${height - innerM - c} L ${width - innerM - c} ${height - innerM}" />
        </g>
        <g fill="${accent}">
          <polygon points="${innerM + 16},${innerM + 8} ${innerM + 24},${innerM + 16} ${innerM + 16},${innerM + 24} ${innerM + 8},${innerM + 16}" />
          <polygon points="${width - innerM - 16},${innerM + 8} ${width - innerM - 8},${innerM + 16} ${width - innerM - 16},${innerM + 24} ${width - innerM - 24},${innerM + 16}" />
          <polygon points="${innerM + 16},${height - innerM - 24} ${innerM + 24},${height - innerM - 16} ${innerM + 16},${height - innerM - 8} ${innerM + 8},${height - innerM - 16}" />
          <polygon points="${width - innerM - 16},${height - innerM - 24} ${width - innerM - 8},${height - innerM - 16} ${width - innerM - 16},${height - innerM - 8} ${width - innerM - 24},${height - innerM - 16}" />
        </g>
      </svg>`;
    }

    case 'modern-ribbon': {
      const ribbon = Math.round(Math.min(width, height) * 0.22);
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
        <rect width="${width}" height="${height}" fill="${bg}" />
        <polygon points="0,0 ${ribbon},0 0,${ribbon}" fill="${accent}" />
        <polygon points="${ribbon + 16},0 ${ribbon + 40},0 0,${ribbon + 40} 0,${ribbon + 16}" fill="${accent}" opacity="0.25" />
        <polygon points="${width},${height} ${width - ribbon},${height} ${width},${height - ribbon}" fill="${accent}" />
        <polygon points="${width - ribbon - 16},${height} ${width - ribbon - 40},${height} ${width},${height - ribbon - 40} ${width},${height - ribbon - 16}" fill="${accent}" opacity="0.25" />
        <rect x="${m}" y="${m}" width="${width - m * 2}" height="${height - m * 2}" fill="none" stroke="${accent}" stroke-width="1.5" opacity="0.35" />
      </svg>`;
    }

    case 'academic-seal': {
      const midX = width / 2;
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
        <rect width="${width}" height="${height}" fill="${bg}" />
        <rect x="${m - 6}" y="${m - 6}" width="${width - (m - 6) * 2}" height="${height - (m - 6) * 2}" fill="none" stroke="${accent}" stroke-width="6" />
        <rect x="${m + 8}" y="${m + 8}" width="${width - (m + 8) * 2}" height="${height - (m + 8) * 2}" fill="none" stroke="${accent}" stroke-width="1.5" stroke-dasharray="6 4" />
        <rect x="${m + 18}" y="${m + 18}" width="${width - (m + 18) * 2}" height="${height - (m + 18) * 2}" fill="none" stroke="${accent}" stroke-width="1" opacity="0.6" />
        <g fill="${accent}">
          <polygon points="${midX},${m - 12} ${midX + 18},${m + 4} ${midX},${m + 20} ${midX - 18},${m + 4}" />
          <polygon points="${midX},${height - m - 20} ${midX + 18},${height - m - 4} ${midX},${height - m + 12} ${midX - 18},${height - m - 4}" />
        </g>
      </svg>`;
    }

    case 'minimal-editorial': {
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
        <rect width="${width}" height="${height}" fill="${bg}" />
        <rect x="0" y="0" width="${width}" height="14" fill="${accent}" />
        <rect x="0" y="${height - 14}" width="${width}" height="14" fill="${accent}" />
        <rect x="${m}" y="${m + 8}" width="${width - m * 2}" height="${height - (m + 8) * 2}" fill="none" stroke="${accent}" stroke-width="1.2" opacity="0.3" />
        <line x1="${m}" y1="${m + 8}" x2="${m + 96}" y2="${m + 8}" stroke="${accent}" stroke-width="4" />
        <line x1="${width - m - 96}" y1="${height - m - 8}" x2="${width - m}" y2="${height - m - 8}" stroke="${accent}" stroke-width="4" />
      </svg>`;
    }

    case 'batik-nusantara': {
      const band = 28;
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
        <defs>
          <pattern id="kawung" width="28" height="28" patternUnits="userSpaceOnUse">
            <rect width="28" height="28" fill="${accent}" fill-opacity="0.08" />
            <path d="M14 0 L28 14 L14 28 L0 14 Z" fill="none" stroke="${accent}" stroke-width="1.2" opacity="0.55" />
            <circle cx="14" cy="14" r="3" fill="${accent}" opacity="0.45" />
          </pattern>
        </defs>
        <rect width="${width}" height="${height}" fill="${bg}" />
        <rect x="${m - 12}" y="${m - 12}" width="${width - (m - 12) * 2}" height="${band}" fill="url(#kawung)" />
        <rect x="${m - 12}" y="${height - m + 12 - band}" width="${width - (m - 12) * 2}" height="${band}" fill="url(#kawung)" />
        <rect x="${m - 12}" y="${m - 12}" width="${band}" height="${height - (m - 12) * 2}" fill="url(#kawung)" />
        <rect x="${width - m + 12 - band}" y="${m - 12}" width="${band}" height="${height - (m - 12) * 2}" fill="url(#kawung)" />
        <rect x="${m - 12}" y="${m - 12}" width="${width - (m - 12) * 2}" height="${height - (m - 12) * 2}" fill="none" stroke="${accent}" stroke-width="2.5" />
        <rect x="${m - 12 + band}" y="${m - 12 + band}" width="${width - (m - 12 + band) * 2}" height="${height - (m - 12 + band) * 2}" fill="none" stroke="${accent}" stroke-width="1.5" />
      </svg>`;
    }

    default: {
      const extended = generateExtendedFrameSvg(frameId, width, height, accent, bg, m);
      if (extended) return extended;
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${bg}" /></svg>`;
    }
  }
}

export function frameSvgToDataUrl(
  frameId: string,
  width: number,
  height: number,
  accentColor: string,
  bgColor: string
): string {
  const svg = generateFrameSvg(frameId, width, height, accentColor, bgColor);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
