export interface BuiltInFrameDef {
  id: string;
  name: string;
  description: string;
  defaultAccent: string;
  defaultBg: string;
}

export const BUILT_IN_FRAMES: BuiltInFrameDef[] = [
  {
    id: 'classic-gold',
    name: 'Klasik Ornamen',
    description: 'Garis ganda formal dengan ornamen sudut elegan',
    defaultAccent: '#B48A3E',
    defaultBg: '#FDFBF7',
  },
  {
    id: 'modern-ribbon',
    name: 'Pita Geometris',
    description: 'Aksen blok sudut tegas bergaya studio modern',
    defaultAccent: '#1D4ED8',
    defaultBg: '#FFFFFF',
  },
  {
    id: 'academic-seal',
    name: 'Akademik Resmi',
    description: 'Bingkai ganda simetris dengan motif berlian',
    defaultAccent: '#1E3A5F',
    defaultBg: '#FAF9F5',
  },
  {
    id: 'minimal-editorial',
    name: 'Editorial Minimalis',
    description: 'Garis arsitektural bersih dengan bilah aksen',
    defaultAccent: '#0F766E',
    defaultBg: '#FFFFFF',
  },
  {
    id: 'batik-nusantara',
    name: 'Geometris Nusantara',
    description: 'Bingkai pola tenun geometris Indonesia',
    defaultAccent: '#7C2D12',
    defaultBg: '#FEFDF9',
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

    default:
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${bg}" /></svg>`;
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
