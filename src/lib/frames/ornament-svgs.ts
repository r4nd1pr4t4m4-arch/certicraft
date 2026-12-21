// Modular SVG generators for the 42 new crisp vector ornaments & seals (color-reactive)

function polygonStarPoints(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  points: number,
  startAngleDeg = -90
): string {
  const coords: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = ((startAngleDeg + (i * 180) / points) * Math.PI) / 180;
    coords.push(`${(cx + Math.cos(angle) * r).toFixed(1)},${(cy + Math.sin(angle) * r).toFixed(1)}`);
  }
  return coords.join(' ');
}

function scallopCirclePath(cx: number, cy: number, outerR: number, innerR: number, teeth: number): string {
  const parts: string[] = [];
  for (let i = 0; i < teeth * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = ((-90 + (i * 180) / teeth) * Math.PI) / 180;
    const x = (cx + Math.cos(angle) * r).toFixed(1);
    const y = (cy + Math.sin(angle) * r).toFixed(1);
    parts.push(`${i === 0 ? 'M' : 'L'}${x} ${y}`);
  }
  return `${parts.join(' ')} Z`;
}

export function generateExtendedOrnamentSvg(ornamentId: string, c: string): string | null {
  switch (ornamentId) {
    // === 1. SEGEL, STEMPEL & LENCANA ===
    case 'wax-seal-official':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">
        <path d="M60 8 C74 5 87 10 95 21 C106 29 113 42 111 58 C115 73 108 88 96 97 C86 108 71 114 56 111 C41 115 26 107 18 94 C7 84 4 68 9 52 C6 37 15 22 29 15 C38 8 49 6 60 8 Z" fill="${c}" opacity="0.22" stroke="${c}" stroke-width="2.6"/>
        <circle cx="60" cy="60" r="38" fill="${c}" opacity="0.88"/>
        <circle cx="60" cy="60" r="32" fill="none" stroke="#FFFFFF" stroke-width="1.6" stroke-dasharray="3 2.5" opacity="0.85"/>
        <polygon points="${polygonStarPoints(60, 60, 17, 7.5, 5)}" fill="#FFFFFF"/>
      </svg>`;

    case 'gold-scallop-seal':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">
        <path d="${scallopCirclePath(60, 60, 56, 47, 24)}" fill="${c}"/>
        <circle cx="60" cy="60" r="41" fill="#FFFFFF" opacity="0.18"/>
        <circle cx="60" cy="60" r="39" fill="none" stroke="#FFFFFF" stroke-width="2"/>
        <circle cx="60" cy="60" r="31" fill="none" stroke="#FFFFFF" stroke-width="1.2" stroke-dasharray="3 3"/>
        <polygon points="${polygonStarPoints(60, 60, 19, 8.5, 5)}" fill="#FFFFFF"/>
      </svg>`;

    case 'oval-agency-stamp':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 110" width="360" height="220">
        <ellipse cx="90" cy="55" rx="82" ry="46" fill="none" stroke="${c}" stroke-width="3.2"/>
        <ellipse cx="90" cy="55" rx="74" ry="38" fill="none" stroke="${c}" stroke-width="1.3"/>
        <ellipse cx="90" cy="55" rx="58" ry="25" fill="none" stroke="${c}" stroke-width="1.2" stroke-dasharray="4 3"/>
        <line x1="22" y1="45" x2="158" y2="45" stroke="${c}" stroke-width="1.4"/>
        <line x1="22" y1="65" x2="158" y2="65" stroke="${c}" stroke-width="1.4"/>
        <polygon points="${polygonStarPoints(90, 55, 7, 3, 5)}" fill="${c}"/>
        <circle cx="42" cy="55" r="2.6" fill="${c}"/>
        <circle cx="138" cy="55" r="2.6" fill="${c}"/>
      </svg>`;

    case 'double-ring-stamp':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 130 130" width="260" height="260">
        <circle cx="65" cy="65" r="58" fill="none" stroke="${c}" stroke-width="3"/>
        <circle cx="65" cy="65" r="51" fill="none" stroke="${c}" stroke-width="1.2"/>
        <circle cx="65" cy="65" r="39" fill="none" stroke="${c}" stroke-width="2.2"/>
        <circle cx="65" cy="65" r="32" fill="${c}" opacity="0.1"/>
        <line x1="30" y1="53" x2="100" y2="53" stroke="${c}" stroke-width="1.3"/>
        <line x1="30" y1="77" x2="100" y2="77" stroke="${c}" stroke-width="1.3"/>
        <polygon points="${polygonStarPoints(65, 22, 5.5, 2.5, 5)}" fill="${c}"/>
        <polygon points="${polygonStarPoints(65, 108, 5.5, 2.5, 5)}" fill="${c}"/>
        <polygon points="${polygonStarPoints(65, 65, 10, 4.5, 5)}" fill="${c}"/>
      </svg>`;

    case 'shield-crest-badge':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 140" width="240" height="280">
        <path d="M60 8 L108 24 L108 66 C108 98 86 119 60 132 C34 119 12 98 12 66 L12 24 Z" fill="${c}" opacity="0.14" stroke="${c}" stroke-width="3.5" stroke-linejoin="round"/>
        <path d="M60 18 L99 31 L99 65 C99 91 81 109 60 121 C39 109 21 91 21 65 L21 31 Z" fill="none" stroke="${c}" stroke-width="1.6" stroke-linejoin="round"/>
        <line x1="21" y1="62" x2="99" y2="62" stroke="${c}" stroke-width="1.5"/>
        <line x1="60" y1="18" x2="60" y2="121" stroke="${c}" stroke-width="1.5" opacity="0.5"/>
        <polygon points="${polygonStarPoints(60, 44, 13, 5.5, 5)}" fill="${c}"/>
        <polygon points="44,82 60,72 76,82 60,96" fill="${c}" opacity="0.78"/>
      </svg>`;

    case 'octagram-official-badge':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">
        <rect x="24" y="24" width="72" height="72" fill="${c}" opacity="0.15" stroke="${c}" stroke-width="2.6"/>
        <rect x="24" y="24" width="72" height="72" transform="rotate(45 60 60)" fill="${c}" opacity="0.15" stroke="${c}" stroke-width="2.6"/>
        <circle cx="60" cy="60" r="29" fill="none" stroke="${c}" stroke-width="2"/>
        <circle cx="60" cy="60" r="23" fill="${c}" opacity="0.9"/>
        <polygon points="${polygonStarPoints(60, 60, 12, 5.5, 8)}" fill="#FFFFFF"/>
      </svg>`;

    case 'verified-check-seal':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">
        <path d="${scallopCirclePath(60, 60, 54, 46, 12)}" fill="${c}"/>
        <circle cx="60" cy="60" r="36" fill="none" stroke="#FFFFFF" stroke-width="2" opacity="0.7"/>
        <path d="M40 61 L54 75 L82 46" fill="none" stroke="#FFFFFF" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;

    case 'sunburst-prestige-seal':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">
        <path d="${scallopCirclePath(60, 60, 57, 37, 20)}" fill="${c}" opacity="0.88"/>
        <circle cx="60" cy="60" r="34" fill="#FFFFFF" stroke="${c}" stroke-width="3"/>
        <circle cx="60" cy="60" r="27" fill="${c}" opacity="0.16" stroke="${c}" stroke-width="1.3"/>
        <polygon points="${polygonStarPoints(60, 60, 16, 7, 5)}" fill="${c}"/>
      </svg>`;

    // === 2. PITA, MEDALI & KARANGAN LAUREL ===
    case 'classic-hanging-medal':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 150" width="240" height="300">
        <polygon points="34,6 54,6 60,54 44,54" fill="${c}" opacity="0.72"/>
        <polygon points="86,6 66,6 60,54 76,54" fill="${c}" opacity="0.92"/>
        <rect x="47" y="54" width="26" height="8" rx="3" fill="${c}"/>
        <circle cx="60" cy="100" r="40" fill="${c}" opacity="0.18" stroke="${c}" stroke-width="4"/>
        <circle cx="60" cy="100" r="31" fill="none" stroke="${c}" stroke-width="1.6" stroke-dasharray="4 3"/>
        <polygon points="${polygonStarPoints(60, 100, 19, 8.5, 5)}" fill="${c}"/>
      </svg>`;

    case 'double-laurel-wreath':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 150" width="320" height="300">
        <path d="M80 132 C34 124 16 86 24 44 C29 25 41 14 54 10" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M80 132 C126 124 144 86 136 44 C131 25 119 14 106 10" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>
        <g fill="${c}">
          <ellipse cx="44" cy="18" rx="9" ry="4" transform="rotate(-55 44 18)"/>
          <ellipse cx="32" cy="36" rx="10" ry="4.5" transform="rotate(-40 32 36)"/>
          <ellipse cx="24" cy="58" rx="11" ry="5" transform="rotate(-20 24 58)"/>
          <ellipse cx="26" cy="82" rx="11" ry="5" transform="rotate(4 26 82)"/>
          <ellipse cx="36" cy="104" rx="11" ry="5" transform="rotate(26 36 104)"/>
          <ellipse cx="54" cy="121" rx="10" ry="4.5" transform="rotate(42 54 121)"/>
          <ellipse cx="116" cy="18" rx="9" ry="4" transform="rotate(55 116 18)"/>
          <ellipse cx="128" cy="36" rx="10" ry="4.5" transform="rotate(40 128 36)"/>
          <ellipse cx="136" cy="58" rx="11" ry="5" transform="rotate(20 136 58)"/>
          <ellipse cx="134" cy="82" rx="11" ry="5" transform="rotate(-4 134 82)"/>
          <ellipse cx="124" cy="104" rx="11" ry="5" transform="rotate(-26 124 104)"/>
          <ellipse cx="106" cy="121" rx="10" ry="4.5" transform="rotate(-42 106 121)"/>
        </g>
        <path d="M68 134 L80 126 L92 134 L84 143 L80 136 L76 143 Z" fill="${c}"/>
      </svg>`;

    case 'curved-banner-ribbon':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 90" width="640" height="180">
        <path d="M12 52 L54 38 L54 74 L12 78 L26 64 Z" fill="${c}" opacity="0.72"/>
        <path d="M308 52 L266 38 L266 74 L308 78 L294 64 Z" fill="${c}" opacity="0.72"/>
        <polygon points="44,68 54,74 54,56" fill="${c}"/>
        <polygon points="276,68 266,74 266,56" fill="${c}"/>
        <path d="M44 26 Q160 6 276 26 L276 68 Q160 48 44 68 Z" fill="${c}" opacity="0.16" stroke="${c}" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M52 32 Q160 14 268 32" fill="none" stroke="${c}" stroke-width="1" opacity="0.6"/>
        <path d="M52 60 Q160 42 268 60" fill="none" stroke="${c}" stroke-width="1" opacity="0.6"/>
      </svg>`;

    case 'horizontal-tail-ribbon':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 64" width="600" height="128">
        <path d="M10 14 L52 14 L52 50 L10 50 L26 32 Z" fill="${c}" opacity="0.78"/>
        <path d="M290 14 L248 14 L248 50 L290 50 L274 32 Z" fill="${c}" opacity="0.78"/>
        <rect x="44" y="8" width="212" height="40" rx="2" fill="${c}"/>
        <rect x="50" y="13" width="200" height="30" fill="none" stroke="#FFFFFF" stroke-width="1.2" opacity="0.75"/>
      </svg>`;

    case 'diagonal-corner-ribbon':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 150" width="300" height="300">
        <polygon points="0,0 56,0 0,56" fill="${c}" opacity="0.14"/>
        <polygon points="74,0 142,0 0,142 0,74" fill="${c}"/>
        <line x1="84" y1="0" x2="0" y2="84" stroke="#FFFFFF" stroke-width="1.6" stroke-dasharray="4 3" opacity="0.8"/>
        <line x1="132" y1="0" x2="0" y2="132" stroke="#FFFFFF" stroke-width="1.6" stroke-dasharray="4 3" opacity="0.8"/>
      </svg>`;

    case 'prestige-crown':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 100" width="280" height="200">
        <path d="M18 74 L12 28 L42 50 L70 14 L98 50 L128 28 L122 74 Z" fill="${c}" opacity="0.2" stroke="${c}" stroke-width="3.2" stroke-linejoin="round"/>
        <rect x="18" y="74" width="104" height="14" rx="4" fill="${c}"/>
        <circle cx="12" cy="24" r="5" fill="${c}"/>
        <circle cx="70" cy="12" r="6" fill="${c}"/>
        <circle cx="128" cy="24" r="5" fill="${c}"/>
        <polygon points="70,40 77,54 70,64 63,54" fill="${c}"/>
      </svg>`;

    case 'competition-rosette':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160" width="240" height="320">
        <polygon points="36,86 58,92 44,152 34,138 18,146" fill="${c}" opacity="0.84"/>
        <polygon points="84,86 62,92 76,152 86,138 102,146" fill="${c}" opacity="0.84"/>
        <polygon points="52,92 68,92 64,146 60,136 56,146" fill="${c}"/>
        <path d="${scallopCirclePath(60, 54, 46, 36, 18)}" fill="${c}"/>
        <circle cx="60" cy="54" r="28" fill="#FFFFFF" stroke="${c}" stroke-width="2"/>
        <circle cx="60" cy="54" r="22" fill="${c}" opacity="0.16"/>
        <polygon points="${polygonStarPoints(60, 54, 13, 6, 5)}" fill="${c}"/>
      </svg>`;

    case 'minimal-trophy-cup':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 130" width="240" height="260">
        <path d="M32 22 L88 22 L84 56 C82 72 72 80 60 80 C48 80 38 72 36 56 Z" fill="${c}" opacity="0.18" stroke="${c}" stroke-width="3" stroke-linejoin="round"/>
        <path d="M33 30 C16 30 14 54 34 56" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M87 30 C104 30 106 54 86 56" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>
        <rect x="55" y="80" width="10" height="22" fill="${c}"/>
        <rect x="38" y="102" width="44" height="8" rx="2" fill="${c}"/>
        <rect x="30" y="110" width="60" height="10" rx="2" fill="${c}" opacity="0.82"/>
        <polygon points="${polygonStarPoints(60, 48, 12, 5.2, 5)}" fill="${c}"/>
      </svg>`;

    // === 3. GARIS PEMBATAS & AKSEN JUDUL ===
    case 'diamond-twin-divider':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 36" width="720" height="72">
        <line x1="10" y1="15" x2="148" y2="15" stroke="${c}" stroke-width="1.6"/>
        <line x1="28" y1="21" x2="148" y2="21" stroke="${c}" stroke-width="1" opacity="0.55"/>
        <line x1="212" y1="15" x2="350" y2="15" stroke="${c}" stroke-width="1.6"/>
        <line x1="212" y1="21" x2="332" y2="21" stroke="${c}" stroke-width="1" opacity="0.55"/>
        <polygon points="166,18 176,8 186,18 176,28" fill="${c}"/>
        <polygon points="174,18 184,8 194,18 184,28" fill="none" stroke="${c}" stroke-width="2"/>
        <polygon points="154,18 159,13 164,18 159,23" fill="${c}" opacity="0.7"/>
        <polygon points="196,18 201,13 206,18 201,23" fill="${c}" opacity="0.7"/>
      </svg>`;

    case 'calligraphy-swirl-divider':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 44" width="720" height="88">
        <path d="M12 22 C48 22 62 10 88 18 C110 25 130 34 156 20 C166 15 173 10 180 6 C187 10 194 15 204 20 C230 34 250 25 272 18 C298 10 312 22 348 22" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round"/>
        <path d="M140 28 Q180 42 220 28" fill="none" stroke="${c}" stroke-width="1.4" stroke-linecap="round" opacity="0.7"/>
        <circle cx="180" cy="22" r="4.5" fill="${c}"/>
        <circle cx="12" cy="22" r="2.8" fill="${c}"/>
        <circle cx="348" cy="22" r="2.8" fill="${c}"/>
      </svg>`;

    case 'leaf-symmetrical-divider':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 40" width="720" height="80">
        <line x1="16" y1="20" x2="152" y2="20" stroke="${c}" stroke-width="1.5"/>
        <line x1="208" y1="20" x2="344" y2="20" stroke="${c}" stroke-width="1.5"/>
        <g fill="${c}">
          <ellipse cx="144" cy="14" rx="10" ry="3.8" transform="rotate(-24 144 14)"/>
          <ellipse cx="144" cy="26" rx="10" ry="3.8" transform="rotate(24 144 26)"/>
          <ellipse cx="122" cy="15" rx="8.5" ry="3.2" transform="rotate(-20 122 15)" opacity="0.78"/>
          <ellipse cx="122" cy="25" rx="8.5" ry="3.2" transform="rotate(20 122 25)" opacity="0.78"/>
          <ellipse cx="216" cy="14" rx="10" ry="3.8" transform="rotate(24 216 14)"/>
          <ellipse cx="216" cy="26" rx="10" ry="3.8" transform="rotate(-24 216 26)"/>
          <ellipse cx="238" cy="15" rx="8.5" ry="3.2" transform="rotate(20 238 15)" opacity="0.78"/>
          <ellipse cx="238" cy="25" rx="8.5" ry="3.2" transform="rotate(-20 238 25)" opacity="0.78"/>
        </g>
        <circle cx="180" cy="20" r="6" fill="none" stroke="${c}" stroke-width="2"/>
        <circle cx="180" cy="20" r="2.6" fill="${c}"/>
        <circle cx="164" cy="20" r="2.2" fill="${c}"/>
        <circle cx="196" cy="20" r="2.2" fill="${c}"/>
      </svg>`;

    case 'art-deco-divider':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 36" width="720" height="72">
        <line x1="8" y1="18" x2="136" y2="18" stroke="${c}" stroke-width="2"/>
        <line x1="224" y1="18" x2="352" y2="18" stroke="${c}" stroke-width="2"/>
        <polyline points="136,18 148,10 162,10 172,4 188,4 198,10 212,10 224,18" fill="none" stroke="${c}" stroke-width="1.8"/>
        <polyline points="136,18 148,26 162,26 172,32 188,32 198,26 212,26 224,18" fill="none" stroke="${c}" stroke-width="1.8"/>
        <polygon points="180,9 190,18 180,27 170,18" fill="${c}"/>
        <rect x="8" y="14" width="8" height="8" fill="${c}"/>
        <rect x="344" y="14" width="8" height="8" fill="${c}"/>
      </svg>`;

    case 'editorial-arrow-accent':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 28" width="720" height="56">
        <line x1="28" y1="14" x2="332" y2="14" stroke="${c}" stroke-width="2"/>
        <polyline points="40,5 22,14 40,23" fill="none" stroke="${c}" stroke-width="2.2" stroke-linejoin="round"/>
        <polyline points="320,5 338,14 320,23" fill="none" stroke="${c}" stroke-width="2.2" stroke-linejoin="round"/>
        <line x1="180" y1="4" x2="180" y2="24" stroke="${c}" stroke-width="2"/>
        <circle cx="180" cy="14" r="4" fill="${c}"/>
      </svg>`;

    case 'soft-wave-divider':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 32" width="720" height="64">
        <path d="M8 16 Q32 4 56 16 T104 16 T152 16 T200 16 T248 16 T296 16 T352 16" fill="none" stroke="${c}" stroke-width="2.4" stroke-linecap="round"/>
        <path d="M24 22 Q48 12 72 22 T120 22 T168 22 T216 22 T264 22 T312 22 T340 22" fill="none" stroke="${c}" stroke-width="1" opacity="0.48" stroke-linecap="round"/>
      </svg>`;

    case 'geometric-dot-divider':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 24" width="720" height="48">
        <line x1="12" y1="12" x2="122" y2="12" stroke="${c}" stroke-width="1.2" opacity="0.5"/>
        <line x1="238" y1="12" x2="348" y2="12" stroke="${c}" stroke-width="1.2" opacity="0.5"/>
        <circle cx="136" cy="12" r="2.2" fill="${c}" opacity="0.6"/>
        <circle cx="150" cy="12" r="3" fill="${c}" opacity="0.78"/>
        <circle cx="164" cy="12" r="4" fill="${c}"/>
        <polygon points="180,4 188,12 180,20 172,12" fill="${c}"/>
        <circle cx="196" cy="12" r="4" fill="${c}"/>
        <circle cx="210" cy="12" r="3" fill="${c}" opacity="0.78"/>
        <circle cx="224" cy="12" r="2.2" fill="${c}" opacity="0.6"/>
      </svg>`;

    case 'ribbon-subtitle-accent':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 52" width="720" height="104">
        <polygon points="10,12 36,12 26,26 36,40 10,40 20,26" fill="${c}" opacity="0.7"/>
        <polygon points="350,12 324,12 334,26 324,40 350,40 340,26" fill="${c}" opacity="0.7"/>
        <rect x="44" y="6" width="272" height="40" rx="2" fill="${c}" opacity="0.1" stroke="${c}" stroke-width="2"/>
        <rect x="50" y="12" width="260" height="28" fill="none" stroke="${c}" stroke-width="1" stroke-dasharray="4 3" opacity="0.65"/>
      </svg>`;

    // === 4. ORNAMEN SUDUT & DEKORASI BINGKAI ===
    case 'victorian-corner':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">
        <path d="M10 110 L10 18 C10 12 12 10 18 10 L110 10" fill="none" stroke="${c}" stroke-width="3.2" stroke-linecap="round"/>
        <path d="M20 96 L20 28 C20 22 22 20 28 20 L96 20" fill="none" stroke="${c}" stroke-width="1.6"/>
        <path d="M20 46 C38 46 46 38 46 20" fill="none" stroke="${c}" stroke-width="2"/>
        <path d="M20 68 C30 68 38 60 36 52 C34 46 26 48 28 56" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M68 20 C68 30 60 38 52 36 C46 34 48 26 56 28" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/>
        <circle cx="20" cy="20" r="4.5" fill="${c}"/>
        <circle cx="110" cy="10" r="3" fill="${c}"/>
        <circle cx="10" cy="110" r="3" fill="${c}"/>
      </svg>`;

    case 'art-deco-corner':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">
        <polyline points="8,112 8,8 112,8" fill="none" stroke="${c}" stroke-width="4"/>
        <polyline points="20,94 20,20 94,20" fill="none" stroke="${c}" stroke-width="2"/>
        <polyline points="32,74 32,32 74,32" fill="none" stroke="${c}" stroke-width="1.5"/>
        <line x1="8" y1="8" x2="54" y2="54" stroke="${c}" stroke-width="2"/>
        <polygon points="8,8 30,8 8,30" fill="${c}"/>
        <rect x="44" y="44" width="12" height="12" transform="rotate(45 50 50)" fill="${c}"/>
      </svg>`;

    case 'floral-classic-corner':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">
        <path d="M16 108 C14 70 28 38 56 22 C74 12 94 12 108 16" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round"/>
        <g fill="${c}" opacity="0.88">
          <ellipse cx="30" cy="64" rx="11" ry="4.5" transform="rotate(-68 30 64)"/>
          <ellipse cx="22" cy="86" rx="10" ry="4" transform="rotate(-82 22 86)"/>
          <ellipse cx="64" cy="30" rx="11" ry="4.5" transform="rotate(-22 64 30)"/>
          <ellipse cx="86" cy="22" rx="10" ry="4" transform="rotate(-8 86 22)"/>
        </g>
        <g fill="${c}">
          <circle cx="28" cy="28" r="5"/>
          <ellipse cx="28" cy="17" rx="4.5" ry="6.5"/>
          <ellipse cx="28" cy="39" rx="4.5" ry="6.5"/>
          <ellipse cx="17" cy="28" rx="6.5" ry="4.5"/>
          <ellipse cx="39" cy="28" rx="6.5" ry="4.5"/>
        </g>
        <circle cx="28" cy="28" r="3" fill="#FFFFFF"/>
      </svg>`;

    case 'minimal-arc-corner':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">
        <path d="M14 106 L14 48 C14 28 28 14 48 14 L106 14" fill="none" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/>
        <path d="M26 90 L26 52 C26 37 37 26 52 26 L90 26" fill="none" stroke="${c}" stroke-width="1.3" stroke-linecap="round" opacity="0.6"/>
        <circle cx="14" cy="14" r="4.5" fill="${c}"/>
      </svg>`;

    case 'kawung-corner-accent':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">
        <polyline points="10,110 10,10 110,10" fill="none" stroke="${c}" stroke-width="2.6"/>
        <g fill="${c}" opacity="0.82">
          <ellipse cx="34" cy="24" rx="10" ry="6" transform="rotate(-45 34 24)"/>
          <ellipse cx="24" cy="34" rx="10" ry="6" transform="rotate(45 24 34)"/>
          <ellipse cx="34" cy="44" rx="10" ry="6" transform="rotate(45 34 44)"/>
          <ellipse cx="44" cy="34" rx="10" ry="6" transform="rotate(-45 44 34)"/>
        </g>
        <circle cx="34" cy="34" r="4" fill="#FFFFFF" stroke="${c}" stroke-width="1.6"/>
        <circle cx="68" cy="20" r="5" fill="none" stroke="${c}" stroke-width="1.6"/>
        <circle cx="20" cy="68" r="5" fill="none" stroke="${c}" stroke-width="1.6"/>
        <polygon points="84,20 92,14 100,20 92,26" fill="${c}" opacity="0.7"/>
        <polygon points="20,84 26,92 20,100 14,92" fill="${c}" opacity="0.7"/>
      </svg>`;

    case 'arabesque-corner-accent':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">
        <path d="M10 112 L10 10 L112 10" fill="none" stroke="${c}" stroke-width="2.6"/>
        <path d="M10 78 C24 78 32 68 32 54 C32 42 42 32 54 32 C68 32 78 24 78 10" fill="${c}" opacity="0.14" stroke="${c}" stroke-width="2"/>
        <path d="M18 18 L52 18 L52 24 L24 24 L24 52 L18 52 Z" fill="${c}"/>
        <polygon points="${polygonStarPoints(44, 44, 11, 5, 8)}" fill="${c}"/>
        <circle cx="44" cy="44" r="3" fill="#FFFFFF"/>
      </svg>`;

    case 'double-ribbon-corner':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">
        <polygon points="0,0 108,0 88,20 20,20 20,88 0,108" fill="${c}" opacity="0.9"/>
        <polyline points="26,102 26,26 102,26" fill="none" stroke="${c}" stroke-width="2.6"/>
        <polyline points="36,84 36,36 84,36" fill="none" stroke="${c}" stroke-width="1.2" stroke-dasharray="4 3"/>
        <line x1="12" y1="68" x2="12" y2="12" stroke="#FFFFFF" stroke-width="1.4" opacity="0.7"/>
        <line x1="12" y1="12" x2="68" y2="12" stroke="#FFFFFF" stroke-width="1.4" opacity="0.7"/>
      </svg>`;

    case 'diamond-sym-corner':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">
        <polyline points="14,108 14,14 108,14" fill="none" stroke="${c}" stroke-width="2.4"/>
        <polygon points="14,14 34,14 14,34" fill="${c}"/>
        <polygon points="48,14 58,6 68,14 58,22" fill="${c}"/>
        <polygon points="14,48 22,58 14,68 6,58" fill="${c}"/>
        <polygon points="84,14 90,9 96,14 90,19" fill="none" stroke="${c}" stroke-width="1.6"/>
        <polygon points="14,84 19,90 14,96 9,90" fill="none" stroke="${c}" stroke-width="1.6"/>
        <polygon points="42,30 54,42 42,54 30,42" fill="${c}" opacity="0.22" stroke="${c}" stroke-width="1.8"/>
      </svg>`;

    case 'side-frame-bracket':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 220" width="120" height="440">
        <path d="M46 12 L24 12 C18 12 16 16 16 24 L16 92 C16 102 10 108 4 110 C10 112 16 118 16 128 L16 196 C16 204 18 208 24 208 L46 208" fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
        <line x1="26" y1="28" x2="26" y2="96" stroke="${c}" stroke-width="1.2" opacity="0.55"/>
        <line x1="26" y1="124" x2="26" y2="192" stroke="${c}" stroke-width="1.2" opacity="0.55"/>
        <polygon points="26,101 35,110 26,119 17,110" fill="${c}"/>
        <circle cx="46" cy="12" r="3.5" fill="${c}"/>
        <circle cx="46" cy="208" r="3.5" fill="${c}"/>
      </svg>`;

    // === 5. MOTIF AKADEMIK, ISLAMI & NUSANTARA ===
    case 'graduation-cap':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 100" width="280" height="200">
        <polygon points="70,12 132,38 70,64 8,38" fill="${c}"/>
        <path d="M36 52 L36 74 C36 82 52 88 70 88 C88 88 104 82 104 74 L104 52 L70 66 Z" fill="${c}" opacity="0.8"/>
        <line x1="120" y1="43" x2="120" y2="74" stroke="${c}" stroke-width="3" stroke-linecap="round"/>
        <circle cx="120" cy="76" r="4.5" fill="${c}"/>
        <polygon points="116,78 124,78 126,90 114,90" fill="${c}" opacity="0.88"/>
      </svg>`;

    case 'academic-book-quill':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 110" width="280" height="220">
        <path d="M16 74 C36 66 56 68 70 78 L70 34 C56 26 36 24 16 32 Z" fill="${c}" opacity="0.18" stroke="${c}" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M124 74 C104 66 84 68 70 78 L70 34 C84 26 104 24 124 32 Z" fill="${c}" opacity="0.18" stroke="${c}" stroke-width="2.5" stroke-linejoin="round"/>
        <line x1="28" y1="44" x2="58" y2="44" stroke="${c}" stroke-width="1.5" opacity="0.6"/>
        <line x1="28" y1="54" x2="58" y2="54" stroke="${c}" stroke-width="1.5" opacity="0.6"/>
        <line x1="82" y1="44" x2="112" y2="44" stroke="${c}" stroke-width="1.5" opacity="0.6"/>
        <line x1="82" y1="54" x2="112" y2="54" stroke="${c}" stroke-width="1.5" opacity="0.6"/>
        <path d="M106 8 C90 16 78 36 70 62 C88 46 106 30 112 10 Z" fill="${c}"/>
        <line x1="70" y1="62" x2="62" y2="86" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>
        <line x1="20" y1="88" x2="120" y2="88" stroke="${c}" stroke-width="2.2" stroke-linecap="round"/>
      </svg>`;

    case 'torch-of-knowledge':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 110 150" width="220" height="300">
        <path d="M55 10 C68 24 76 38 68 54 C65 60 60 63 55 63 C46 63 38 54 41 42 C43 32 49 22 55 10 Z" fill="${c}"/>
        <path d="M55 26 C61 36 63 44 58 54 C52 54 48 48 49 41 C50 35 52 30 55 26 Z" fill="#FFFFFF" opacity="0.65"/>
        <path d="M32 66 L78 66 L68 84 L42 84 Z" fill="${c}"/>
        <rect x="47" y="84" width="16" height="44" rx="3" fill="${c}" opacity="0.88"/>
        <line x1="42" y1="96" x2="68" y2="96" stroke="${c}" stroke-width="2.5"/>
        <line x1="44" y1="112" x2="66" y2="112" stroke="${c}" stroke-width="2.5"/>
        <path d="M40 130 L70 130 L64 140 L46 140 Z" fill="${c}"/>
      </svg>`;

    case 'rub-el-hizb-star':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">
        <rect x="24" y="24" width="72" height="72" fill="${c}" opacity="0.14" stroke="${c}" stroke-width="3.2"/>
        <rect x="24" y="24" width="72" height="72" transform="rotate(45 60 60)" fill="${c}" opacity="0.14" stroke="${c}" stroke-width="3.2"/>
        <rect x="33" y="33" width="54" height="54" fill="none" stroke="${c}" stroke-width="1.3"/>
        <rect x="33" y="33" width="54" height="54" transform="rotate(45 60 60)" fill="none" stroke="${c}" stroke-width="1.3"/>
        <circle cx="60" cy="60" r="10" fill="${c}"/>
        <circle cx="60" cy="60" r="4" fill="#FFFFFF"/>
      </svg>`;

    case 'dome-crescent-emblem':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 130" width="240" height="260">
        <path d="M63 8 A12 12 0 1 0 74 25 A9.5 9.5 0 1 1 63 8 Z" fill="${c}"/>
        <line x1="60" y1="26" x2="60" y2="38" stroke="${c}" stroke-width="2.5"/>
        <path d="M18 92 C18 60 40 42 60 36 C80 42 102 60 102 92 Z" fill="${c}" opacity="0.2" stroke="${c}" stroke-width="3"/>
        <path d="M36 92 C36 66 48 48 60 38 C72 48 84 66 84 92" fill="none" stroke="${c}" stroke-width="1.6"/>
        <rect x="14" y="92" width="92" height="12" rx="2" fill="${c}"/>
        <rect x="24" y="104" width="72" height="10" rx="2" fill="${c}" opacity="0.72"/>
      </svg>`;

    case 'arabesque-medallion':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">
        <path d="${scallopCirclePath(60, 60, 56, 44, 8)}" fill="${c}" opacity="0.16" stroke="${c}" stroke-width="2.6"/>
        <path d="${scallopCirclePath(60, 60, 44, 34, 8)}" fill="none" stroke="${c}" stroke-width="1.6"/>
        <polygon points="${polygonStarPoints(60, 60, 28, 13, 8)}" fill="none" stroke="${c}" stroke-width="2"/>
        <polygon points="${polygonStarPoints(60, 60, 14, 7, 8)}" fill="${c}"/>
        <circle cx="60" cy="60" r="4" fill="#FFFFFF"/>
      </svg>`;

    case 'gunungan-wayang-modern':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160" width="240" height="320">
        <path d="M60 8 C72 36 106 66 106 106 C106 126 94 138 78 144 L42 144 C26 138 14 126 14 106 C14 66 48 36 60 8 Z" fill="${c}" opacity="0.15" stroke="${c}" stroke-width="3" stroke-linejoin="round"/>
        <path d="M60 28 C68 50 92 74 92 106 C92 120 84 130 72 136 L48 136 C36 130 28 120 28 106 C28 74 52 50 60 28 Z" fill="none" stroke="${c}" stroke-width="1.5"/>
        <line x1="60" y1="34" x2="60" y2="144" stroke="${c}" stroke-width="2.2"/>
        <path d="M60 72 Q42 64 38 78" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M60 72 Q78 64 82 78" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M60 94 Q38 86 34 102" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M60 94 Q82 86 86 102" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/>
        <rect x="44" y="114" width="32" height="22" rx="2" fill="${c}" opacity="0.8"/>
        <rect x="52" y="122" width="16" height="14" fill="#FFFFFF" opacity="0.85"/>
      </svg>`;

    case 'mega-mendung-motif':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 90" width="440" height="180">
        <path d="M18 68 C10 52 24 38 42 44 C48 26 74 20 90 34 C98 16 128 14 140 34 C156 20 180 28 186 46 C202 42 212 56 202 68 Z" fill="${c}" opacity="0.16" stroke="${c}" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M36 68 C32 56 44 48 56 54 C62 40 80 38 92 48 C102 34 124 34 134 48 C146 38 164 42 170 54 C180 50 190 58 184 68" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round"/>
        <path d="M58 68 C58 58 72 54 84 60 C96 48 124 48 136 60 C148 54 162 58 162 68" fill="none" stroke="${c}" stroke-width="1.6" stroke-linecap="round"/>
      </svg>`;

    case 'songket-diamond-emblem':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 120" width="360" height="240">
        <polygon points="90,8 172,60 90,112 8,60" fill="${c}" opacity="0.14" stroke="${c}" stroke-width="3"/>
        <polygon points="90,22 152,60 90,98 28,60" fill="none" stroke="${c}" stroke-width="1.8" stroke-dasharray="5 3"/>
        <polygon points="90,34 130,60 90,86 50,60" fill="${c}" opacity="0.28" stroke="${c}" stroke-width="2"/>
        <polygon points="${polygonStarPoints(90, 60, 18, 8, 8)}" fill="${c}"/>
        <circle cx="90" cy="60" r="4.5" fill="#FFFFFF"/>
        <circle cx="38" cy="60" r="3" fill="${c}"/>
        <circle cx="142" cy="60" r="3" fill="${c}"/>
      </svg>`;

    default:
      return null;
  }
}
