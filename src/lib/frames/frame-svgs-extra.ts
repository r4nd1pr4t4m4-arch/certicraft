// Modular SVG generators for the 15 new built-in vector certificate frames

export function generateExtendedFrameSvg(
  frameId: string,
  width: number,
  height: number,
  accent: string,
  bg: string,
  m: number
): string | null {
  const w = width;
  const h = height;
  const midX = w / 2;
  const midY = h / 2;
  const innerM = m + 12;

  switch (frameId) {
    // === KLASIK ===
    case 'victorian-filigree': {
      const corner = (tx: number, ty: number, sx: number, sy: number) =>
        `<g transform="translate(${tx},${ty}) scale(${sx},${sy})" fill="none" stroke="${accent}" stroke-linecap="round">
          <path d="M0 78 L0 10 C0 4 4 0 10 0 L78 0" stroke-width="3"/>
          <path d="M10 56 C24 56 36 44 36 30 C36 22 44 10 56 10" stroke-width="1.6"/>
          <path d="M10 34 C22 34 34 22 34 10" stroke-width="1.4" opacity="0.7"/>
          <circle cx="14" cy="14" r="4" fill="${accent}" stroke="none"/>
        </g>`;
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <rect width="${w}" height="${h}" fill="${bg}" />
        <rect x="${m - 4}" y="${m - 4}" width="${w - (m - 4) * 2}" height="${h - (m - 4) * 2}" fill="none" stroke="${accent}" stroke-width="2.6" />
        <rect x="${innerM + 2}" y="${innerM + 2}" width="${w - (innerM + 2) * 2}" height="${h - (innerM + 2) * 2}" fill="none" stroke="${accent}" stroke-width="1" opacity="0.65" />
        ${corner(m + 4, m + 4, 1, 1)}
        ${corner(w - m - 4, m + 4, -1, 1)}
        ${corner(m + 4, h - m - 4, 1, -1)}
        ${corner(w - m - 4, h - m - 4, -1, -1)}
      </svg>`;
    }

    case 'royal-double-gold':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <rect width="${w}" height="${h}" fill="${bg}" />
        <rect x="${m - 10}" y="${m - 10}" width="${w - (m - 10) * 2}" height="${h - (m - 10) * 2}" fill="none" stroke="${accent}" stroke-width="8" />
        <rect x="${m + 2}" y="${m + 2}" width="${w - (m + 2) * 2}" height="${h - (m + 2) * 2}" fill="none" stroke="${accent}" stroke-width="1.4" opacity="0.7" />
        <rect x="${m + 10}" y="${m + 10}" width="${w - (m + 10) * 2}" height="${h - (m + 10) * 2}" fill="none" stroke="${accent}" stroke-width="3" />
        <g fill="${accent}">
          <rect x="${m - 14}" y="${m - 14}" width="22" height="22" />
          <rect x="${w - m - 8}" y="${m - 14}" width="22" height="22" />
          <rect x="${m - 14}" y="${h - m - 8}" width="22" height="22" />
          <rect x="${w - m - 8}" y="${h - m - 8}" width="22" height="22" />
        </g>
        <g fill="${bg}">
          <polygon points="${m - 3},${m - 10} ${m + 4},${m - 3} ${m - 3},${m + 4} ${m - 10},${m - 3}" />
          <polygon points="${w - m + 3},${m - 10} ${w - m + 10},${m - 3} ${w - m + 3},${m + 4} ${w - m - 4},${m - 3}" />
          <polygon points="${m - 3},${h - m - 4} ${m + 4},${h - m + 3} ${m - 3},${h - m + 10} ${m - 10},${h - m + 3}" />
          <polygon points="${w - m + 3},${h - m - 4} ${w - m + 10},${h - m + 3} ${w - m + 3},${h - m + 10} ${w - m - 4},${h - m + 3}" />
        </g>
      </svg>`;

    case 'baroque-corner-frame': {
      const bCorner = (tx: number, ty: number, sx: number, sy: number) =>
        `<g transform="translate(${tx},${ty}) scale(${sx},${sy})">
          <path d="M0 0 L68 0 Q52 14 40 16 Q22 20 16 40 Q14 52 0 68 Z" fill="${accent}" opacity="0.18"/>
          <path d="M0 72 C0 40 14 14 72 0" fill="none" stroke="${accent}" stroke-width="2.2"/>
          <path d="M12 46 C12 28 28 12 46 12" fill="none" stroke="${accent}" stroke-width="1.2"/>
          <circle cx="20" cy="20" r="3.5" fill="${accent}"/>
        </g>`;
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <rect width="${w}" height="${h}" fill="${bg}" />
        <rect x="${m}" y="${m}" width="${w - m * 2}" height="${h - m * 2}" fill="none" stroke="${accent}" stroke-width="2.4" />
        <rect x="${innerM}" y="${innerM}" width="${w - innerM * 2}" height="${h - innerM * 2}" fill="none" stroke="${accent}" stroke-width="1" opacity="0.55" />
        ${bCorner(m, m, 1, 1)}
        ${bCorner(w - m, m, -1, 1)}
        ${bCorner(m, h - m, 1, -1)}
        ${bCorner(w - m, h - m, -1, -1)}
      </svg>`;
    }

    // === MODERN ===
    case 'diagonal-contrast': {
      const band = Math.round(Math.min(w, h) * 0.28);
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <rect width="${w}" height="${h}" fill="${bg}" />
        <polygon points="0,0 ${band},0 0,${band * 0.65}" fill="${accent}" />
        <polygon points="${band + 18},0 ${band + 36},0 0,${band * 0.65 + 14} 0,${band * 0.65 + 2}" fill="${accent}" opacity="0.3" />
        <polygon points="${w},${h} ${w - band},${h} ${w},${h - band * 0.65}" fill="${accent}" />
        <polygon points="${w - band - 18},${h} ${w - band - 36},${h} ${w},${h - band * 0.65 - 14} ${w},${h - band * 0.65 - 2}" fill="${accent}" opacity="0.3" />
        <rect x="${m}" y="${m}" width="${w - m * 2}" height="${h - m * 2}" fill="none" stroke="${accent}" stroke-width="1.8" opacity="0.5" />
      </svg>`;
    }

    case 'architectural-thin':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <rect width="${w}" height="${h}" fill="${bg}" />
        <rect x="${m}" y="${m}" width="${w - m * 2}" height="${h - m * 2}" fill="none" stroke="${accent}" stroke-width="1.4" opacity="0.45" />
        <g stroke="${accent}" stroke-width="3" fill="none">
          <path d="M ${m - 10} ${m + 46} L ${m - 10} ${m - 10} L ${m + 46} ${m - 10}" />
          <path d="M ${w - m + 10} ${m + 46} L ${w - m + 10} ${m - 10} L ${w - m - 46} ${m - 10}" />
          <path d="M ${m - 10} ${h - m - 46} L ${m - 10} ${h - m + 10} L ${m + 46} ${h - m + 10}" />
          <path d="M ${w - m + 10} ${h - m - 46} L ${w - m + 10} ${h - m + 10} L ${w - m - 46} ${h - m + 10}" />
        </g>
        <rect x="0" y="${midY - 70}" width="8" height="140" fill="${accent}" />
        <rect x="${w - 8}" y="${midY - 70}" width="8" height="140" fill="${accent}" />
      </svg>`;

    // === AKADEMIK ===
    case 'diploma-double-border':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <rect width="${w}" height="${h}" fill="${bg}" />
        <rect x="${m - 8}" y="${m - 8}" width="${w - (m - 8) * 2}" height="${h - (m - 8) * 2}" fill="none" stroke="${accent}" stroke-width="5" />
        <rect x="${m + 4}" y="${m + 4}" width="${w - (m + 4) * 2}" height="${h - (m + 4) * 2}" fill="none" stroke="${accent}" stroke-width="1.2" />
        <rect x="${m + 14}" y="${m + 14}" width="${w - (m + 14) * 2}" height="${h - (m + 14) * 2}" fill="none" stroke="${accent}" stroke-width="3" />
        <rect x="${m + 22}" y="${m + 22}" width="${w - (m + 22) * 2}" height="${h - (m + 22) * 2}" fill="none" stroke="${accent}" stroke-width="0.9" opacity="0.6" />
        <g fill="${accent}">
          <rect x="${m - 12}" y="${m - 12}" width="18" height="18" />
          <rect x="${w - m - 6}" y="${m - 12}" width="18" height="18" />
          <rect x="${m - 12}" y="${h - m - 6}" width="18" height="18" />
          <rect x="${w - m - 6}" y="${h - m - 6}" width="18" height="18" />
        </g>
      </svg>`;

    case 'faculty-crest-frame':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <rect width="${w}" height="${h}" fill="${bg}" />
        <rect x="${m - 8}" y="${m - 8}" width="${w - (m - 8) * 2}" height="${h - (m - 8) * 2}" fill="none" stroke="${accent}" stroke-width="2.5" />
        <rect x="${m + 6}" y="${m + 6}" width="${w - (m + 6) * 2}" height="${h - (m + 6) * 2}" fill="none" stroke="${accent}" stroke-width="1.2" opacity="0.65" />
        <rect x="${midX - 58}" y="${m - 18}" width="116" height="22" fill="${bg}" />
        <polygon points="${midX},${m - 18} ${midX + 14},${m - 7} ${midX},${m + 4} ${midX - 14},${m - 7}" fill="${accent}" />
        <line x1="${midX - 54}" y1="${m - 7}" x2="${midX - 20}" y2="${m - 7}" stroke="${accent}" stroke-width="2.4" />
        <line x1="${midX + 20}" y1="${m - 7}" x2="${midX + 54}" y2="${m - 7}" stroke="${accent}" stroke-width="2.4" />
        <rect x="${midX - 58}" y="${h - m - 4}" width="116" height="22" fill="${bg}" />
        <polygon points="${midX},${h - m - 4} ${midX + 14},${h - m + 7} ${midX},${h - m + 18} ${midX - 14},${h - m + 7}" fill="${accent}" />
        <line x1="${midX - 54}" y1="${h - m + 7}" x2="${midX - 20}" y2="${h - m + 7}" stroke="${accent}" stroke-width="2.4" />
        <line x1="${midX + 20}" y1="${h - m + 7}" x2="${midX + 54}" y2="${h - m + 7}" stroke="${accent}" stroke-width="2.4" />
      </svg>`;

    case 'competency-frame':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <rect width="${w}" height="${h}" fill="${bg}" />
        <rect x="0" y="0" width="20" height="${h}" fill="${accent}" />
        <rect x="26" y="0" width="5" height="${h}" fill="${accent}" opacity="0.32" />
        <rect x="${m + 14}" y="${m}" width="${w - (m + 14) - m}" height="${h - m * 2}" fill="none" stroke="${accent}" stroke-width="1.5" opacity="0.45" />
        <line x1="${m + 14}" y1="${m}" x2="${w - m}" y2="${m}" stroke="${accent}" stroke-width="3" />
        <line x1="${m + 14}" y1="${h - m}" x2="${w - m}" y2="${h - m}" stroke="${accent}" stroke-width="3" />
      </svg>`;

    // === ISLAMI ===
    case 'islamic-dome-corners': {
      const iCorner = (tx: number, ty: number, sx: number, sy: number) =>
        `<g transform="translate(${tx},${ty}) scale(${sx},${sy})">
          <path d="M0 0 L64 0 C64 26 42 36 30 36 C36 42 26 64 0 64 Z" fill="${accent}" opacity="0.16" stroke="${accent}" stroke-width="1.8"/>
          <polygon points="20,6 24,14 32,14 26,20 28,28 20,23 12,28 14,20 8,14 16,14" fill="${accent}"/>
        </g>`;
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <rect width="${w}" height="${h}" fill="${bg}" />
        <rect x="${m - 6}" y="${m - 6}" width="${w - (m - 6) * 2}" height="${h - (m - 6) * 2}" fill="none" stroke="${accent}" stroke-width="3.2" />
        <rect x="${m + 8}" y="${m + 8}" width="${w - (m + 8) * 2}" height="${h - (m + 8) * 2}" fill="none" stroke="${accent}" stroke-width="1.2" opacity="0.65" />
        ${iCorner(m - 6, m - 6, 1, 1)}
        ${iCorner(w - m + 6, m - 6, -1, 1)}
        ${iCorner(m - 6, h - m + 6, 1, -1)}
        ${iCorner(w - m + 6, h - m + 6, -1, -1)}
      </svg>`;
    }

    case 'rub-el-hizb-border': {
      const band = 26;
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <defs>
          <pattern id="rubPattern" width="26" height="26" patternUnits="userSpaceOnUse">
            <rect width="26" height="26" fill="${accent}" fill-opacity="0.06" />
            <rect x="6" y="6" width="14" height="14" fill="none" stroke="${accent}" stroke-width="1" opacity="0.65" />
            <rect x="6" y="6" width="14" height="14" transform="rotate(45 13 13)" fill="none" stroke="${accent}" stroke-width="1" opacity="0.65" />
          </pattern>
        </defs>
        <rect width="${w}" height="${h}" fill="${bg}" />
        <rect x="${m - 10}" y="${m - 10}" width="${w - (m - 10) * 2}" height="${band}" fill="url(#rubPattern)" />
        <rect x="${m - 10}" y="${h - m + 10 - band}" width="${w - (m - 10) * 2}" height="${band}" fill="url(#rubPattern)" />
        <rect x="${m - 10}" y="${m - 10}" width="${band}" height="${h - (m - 10) * 2}" fill="url(#rubPattern)" />
        <rect x="${w - m + 10 - band}" y="${m - 10}" width="${band}" height="${h - (m - 10) * 2}" fill="url(#rubPattern)" />
        <rect x="${m - 10}" y="${m - 10}" width="${w - (m - 10) * 2}" height="${h - (m - 10) * 2}" fill="none" stroke="${accent}" stroke-width="2.5" />
        <rect x="${m - 10 + band}" y="${m - 10 + band}" width="${w - (m - 10 + band) * 2}" height="${h - (m - 10 + band) * 2}" fill="none" stroke="${accent}" stroke-width="1.5" />
      </svg>`;
    }

    case 'middle-east-lattice':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <defs>
          <pattern id="lattice" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M10 0 L20 10 L10 20 L0 10 Z" fill="none" stroke="${accent}" stroke-width="1" opacity="0.45" />
            <path d="M0 0 L20 20 M20 0 L0 20" stroke="${accent}" stroke-width="0.6" opacity="0.25" />
          </pattern>
        </defs>
        <rect width="${w}" height="${h}" fill="${bg}" />
        <rect x="0" y="0" width="${w}" height="${m + 8}" fill="url(#lattice)" />
        <rect x="0" y="${h - m - 8}" width="${w}" height="${m + 8}" fill="url(#lattice)" />
        <rect x="${m - 4}" y="${m + 8}" width="${w - (m - 4) * 2}" height="${h - (m + 8) * 2}" fill="${bg}" stroke="${accent}" stroke-width="2.4" />
        <rect x="${m + 6}" y="${m + 18}" width="${w - (m + 6) * 2}" height="${h - (m + 18) * 2}" fill="none" stroke="${accent}" stroke-width="1" stroke-dasharray="4 3" opacity="0.7" />
      </svg>`;

    case 'mihrab-arch-frame':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <rect width="${w}" height="${h}" fill="${bg}" />
        <rect x="${m - 6}" y="${m - 6}" width="${w - (m - 6) * 2}" height="${h - (m - 6) * 2}" fill="none" stroke="${accent}" stroke-width="2.8" />
        <path d="M ${innerM + 36} ${innerM} L ${w - innerM - 36} ${innerM} Q ${w - innerM} ${innerM} ${w - innerM} ${innerM + 36} L ${w - innerM} ${h - innerM - 36} Q ${w - innerM} ${h - innerM} ${w - innerM - 36} ${h - innerM} L ${innerM + 36} ${h - innerM} Q ${innerM} ${h - innerM} ${innerM} ${h - innerM - 36} L ${innerM} ${innerM + 36} Q ${innerM} ${innerM} ${innerM + 36} ${innerM} Z" fill="none" stroke="${accent}" stroke-width="1.6" />
        <path d="M ${midX - 42} ${m - 6} C ${midX - 24} ${m + 16} ${midX - 10} ${m + 18} ${midX} ${m + 24} C ${midX + 10} ${m + 18} ${midX + 24} ${m + 16} ${midX + 42} ${m - 6}" fill="${accent}" opacity="0.16" stroke="${accent}" stroke-width="1.6"/>
      </svg>`;

    // === NUSANTARA ===
    case 'parang-diagonal-border': {
      const band = 26;
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <defs>
          <pattern id="parang" width="24" height="24" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
            <rect width="24" height="24" fill="${accent}" fill-opacity="0.06" />
            <path d="M0 6 Q6 0 12 6 T24 6" fill="none" stroke="${accent}" stroke-width="2" opacity="0.58" />
            <path d="M0 18 Q6 12 12 18 T24 18" fill="none" stroke="${accent}" stroke-width="1.4" opacity="0.4" />
          </pattern>
        </defs>
        <rect width="${w}" height="${h}" fill="${bg}" />
        <rect x="${m - 10}" y="${m - 10}" width="${w - (m - 10) * 2}" height="${band}" fill="url(#parang)" />
        <rect x="${m - 10}" y="${h - m + 10 - band}" width="${w - (m - 10) * 2}" height="${band}" fill="url(#parang)" />
        <rect x="${m - 10}" y="${m - 10}" width="${band}" height="${h - (m - 10) * 2}" fill="url(#parang)" />
        <rect x="${w - m + 10 - band}" y="${m - 10}" width="${band}" height="${h - (m - 10) * 2}" fill="url(#parang)" />
        <rect x="${m - 10}" y="${m - 10}" width="${w - (m - 10) * 2}" height="${h - (m - 10) * 2}" fill="none" stroke="${accent}" stroke-width="2.6" />
        <rect x="${m - 10 + band}" y="${m - 10 + band}" width="${w - (m - 10 + band) * 2}" height="${h - (m - 10 + band) * 2}" fill="none" stroke="${accent}" stroke-width="1.4" />
      </svg>`;
    }

    case 'mega-mendung-edge': {
      const band = 32;
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <defs>
          <pattern id="megamendung" width="48" height="24" patternUnits="userSpaceOnUse">
            <rect width="48" height="24" fill="${accent}" fill-opacity="0.06" />
            <path d="M2 18 C4 10 14 8 18 14 C22 6 34 6 38 14 C42 10 46 12 46 18 Z" fill="${accent}" opacity="0.24" stroke="${accent}" stroke-width="1" />
          </pattern>
        </defs>
        <rect width="${w}" height="${h}" fill="${bg}" />
        <rect x="0" y="0" width="${w}" height="${band}" fill="url(#megamendung)" />
        <rect x="0" y="${h - band}" width="${w}" height="${band}" fill="url(#megamendung)" transform="rotate(180 ${midX} ${h - band / 2})" />
        <rect x="${m - 4}" y="${band + 12}" width="${w - (m - 4) * 2}" height="${h - (band + 12) * 2}" fill="none" stroke="${accent}" stroke-width="2.2" />
        <rect x="${m + 6}" y="${band + 22}" width="${w - (m + 6) * 2}" height="${h - (band + 22) * 2}" fill="none" stroke="${accent}" stroke-width="1" opacity="0.5" />
      </svg>`;
    }

    case 'songket-diamond-border': {
      const band = 26;
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
        <defs>
          <pattern id="songket" width="26" height="26" patternUnits="userSpaceOnUse">
            <rect width="26" height="26" fill="${accent}" fill-opacity="0.08" />
            <polygon points="13,2 24,13 13,24 2,13" fill="none" stroke="${accent}" stroke-width="1.3" opacity="0.65" />
            <polygon points="13,7 19,13 13,19 7,13" fill="${accent}" opacity="0.5" />
          </pattern>
        </defs>
        <rect width="${w}" height="${h}" fill="${bg}" />
        <rect x="${m - 10}" y="${m - 10}" width="${w - (m - 10) * 2}" height="${band}" fill="url(#songket)" />
        <rect x="${m - 10}" y="${h - m + 10 - band}" width="${w - (m - 10) * 2}" height="${band}" fill="url(#songket)" />
        <rect x="${m - 10}" y="${m - 10}" width="${band}" height="${h - (m - 10) * 2}" fill="url(#songket)" />
        <rect x="${w - m + 10 - band}" y="${m - 10}" width="${band}" height="${h - (m - 10) * 2}" fill="url(#songket)" />
        <rect x="${m - 10}" y="${m - 10}" width="${w - (m - 10) * 2}" height="${h - (m - 10) * 2}" fill="none" stroke="${accent}" stroke-width="2.6" />
        <rect x="${m - 10 + band}" y="${m - 10 + band}" width="${w - (m - 10 + band) * 2}" height="${h - (m - 10 + band) * 2}" fill="none" stroke="${accent}" stroke-width="1.5" />
        <g fill="${accent}">
          <rect x="${m - 12}" y="${m - 12}" width="${band + 4}" height="${band + 4}" opacity="0.88" />
          <rect x="${w - m - band + 8}" y="${m - 12}" width="${band + 4}" height="${band + 4}" opacity="0.88" />
          <rect x="${m - 12}" y="${h - m - band + 8}" width="${band + 4}" height="${band + 4}" opacity="0.88" />
          <rect x="${w - m - band + 8}" y="${h - m - band + 8}" width="${band + 4}" height="${band + 4}" opacity="0.88" />
        </g>
      </svg>`;
    }

    default:
      return null;
  }
}
