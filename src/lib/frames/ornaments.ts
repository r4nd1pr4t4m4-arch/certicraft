export interface VectorOrnamentDef {
  id: string;
  name: string;
  defaultColor: string;
  defaultWidth: number;
  defaultHeight: number;
}

export const VECTOR_ORNAMENTS: VectorOrnamentDef[] = [
  {
    id: 'seal-medal',
    name: 'Segel Medali',
    defaultColor: '#B48A3E',
    defaultWidth: 112,
    defaultHeight: 112,
  },
  {
    id: 'award-ribbon',
    name: 'Pita Penghargaan',
    defaultColor: '#1D4ED8',
    defaultWidth: 108,
    defaultHeight: 136,
  },
  {
    id: 'classic-divider',
    name: 'Pembatas Klasik',
    defaultColor: '#A67C37',
    defaultWidth: 320,
    defaultHeight: 28,
  },
  {
    id: 'star-crest',
    name: 'Bintang Prestasi',
    defaultColor: '#B48A3E',
    defaultWidth: 120,
    defaultHeight: 44,
  },
  {
    id: 'corner-laurel',
    name: 'Karangan Daun',
    defaultColor: '#0F766E',
    defaultWidth: 128,
    defaultHeight: 110,
  },
  {
    id: 'official-stamp',
    name: 'Stempel Lingkar',
    defaultColor: '#1E3A5F',
    defaultWidth: 116,
    defaultHeight: 116,
  },
];

function safeColor(color: string): string {
  return (color || '#B48A3E').replace(/[^#a-zA-Z0-9(),.\s%-]/g, '');
}

export function generateOrnamentSvg(ornamentId: string, color: string): string {
  const c = safeColor(color);
  switch (ornamentId) {
    case 'seal-medal':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">
        <path d="M60 4 L69 14 L82 9 L87 22 L101 22 L101 36 L113 42 L108 55 L116 66 L106 76 L109 89 L96 94 L94 108 L80 107 L73 118 L60 112 L47 118 L40 107 L26 108 L24 94 L11 89 L14 76 L4 66 L12 55 L7 42 L19 36 L19 22 L33 22 L38 9 L51 14 Z" fill="${c}" opacity="0.18" stroke="${c}" stroke-width="2.5"/>
        <circle cx="60" cy="60" r="39" fill="none" stroke="${c}" stroke-width="2.5"/>
        <circle cx="60" cy="60" r="33" fill="none" stroke="${c}" stroke-width="1.2" stroke-dasharray="4 3"/>
        <polygon points="60,36 66,52 83,52 69,62 74,78 60,68 46,78 51,62 37,52 54,52" fill="${c}"/>
      </svg>`;

    case 'award-ribbon':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 150" width="240" height="300">
        <polygon points="36,80 54,80 48,144 38,132 24,142" fill="${c}" opacity="0.82"/>
        <polygon points="84,80 66,80 72,144 82,132 96,142" fill="${c}" opacity="0.82"/>
        <circle cx="60" cy="52" r="38" fill="#FFFFFF" stroke="${c}" stroke-width="5"/>
        <circle cx="60" cy="52" r="30" fill="${c}" opacity="0.14" stroke="${c}" stroke-width="1.5"/>
        <polygon points="60,30 65,44 80,44 68,53 73,67 60,58 47,67 52,53 40,44 55,44" fill="${c}"/>
      </svg>`;

    case 'classic-divider':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 36" width="720" height="72">
        <line x1="8" y1="18" x2="146" y2="18" stroke="${c}" stroke-width="2"/>
        <line x1="214" y1="18" x2="352" y2="18" stroke="${c}" stroke-width="2"/>
        <line x1="36" y1="23" x2="140" y2="23" stroke="${c}" stroke-width="1" opacity="0.5"/>
        <line x1="220" y1="23" x2="324" y2="23" stroke="${c}" stroke-width="1" opacity="0.5"/>
        <polygon points="180,4 198,18 180,32 162,18" fill="none" stroke="${c}" stroke-width="2.2"/>
        <polygon points="180,10 189,18 180,26 171,18" fill="${c}"/>
        <circle cx="152" cy="18" r="3.5" fill="${c}"/>
        <circle cx="208" cy="18" r="3.5" fill="${c}"/>
      </svg>`;

    case 'star-crest':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 60" width="360" height="120">
        <polygon points="90,6 96,24 115,24 100,35 106,53 90,42 74,53 80,35 65,24 84,24" fill="${c}"/>
        <polygon points="44,18 48,30 60,30 50,37 54,48 44,41 34,48 38,37 28,30 40,30" fill="${c}" opacity="0.75"/>
        <polygon points="136,18 140,30 152,30 142,37 146,48 136,41 126,48 130,37 120,30 132,30" fill="${c}" opacity="0.75"/>
        <circle cx="14" cy="34" r="3.5" fill="${c}" opacity="0.5"/>
        <circle cx="166" cy="34" r="3.5" fill="${c}" opacity="0.5"/>
      </svg>`;

    case 'corner-laurel':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 130" width="320" height="260">
        <path d="M80 114 C44 106 20 76 22 34" fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round"/>
        <path d="M80 114 C116 106 140 76 138 34" fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round"/>
        <g fill="${c}" opacity="0.88">
          <ellipse cx="26" cy="44" rx="10" ry="5" transform="rotate(-35 26 44)"/>
          <ellipse cx="32" cy="64" rx="11" ry="5.5" transform="rotate(-20 32 64)"/>
          <ellipse cx="44" cy="84" rx="11" ry="5.5" transform="rotate(0 44 84)"/>
          <ellipse cx="62" cy="100" rx="10" ry="5" transform="rotate(20 62 100)"/>
          <ellipse cx="134" cy="44" rx="10" ry="5" transform="rotate(35 134 44)"/>
          <ellipse cx="128" cy="64" rx="11" ry="5.5" transform="rotate(20 128 64)"/>
          <ellipse cx="116" cy="84" rx="11" ry="5.5" transform="rotate(0 116 84)"/>
          <ellipse cx="98" cy="100" rx="10" ry="5" transform="rotate(-20 98 100)"/>
        </g>
        <polygon points="80,26 84,38 97,38 87,45 91,57 80,50 69,57 73,45 63,38 76,38" fill="${c}"/>
      </svg>`;

    case 'official-stamp':
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 140" width="280" height="280">
        <circle cx="70" cy="70" r="62" fill="none" stroke="${c}" stroke-width="3.5"/>
        <circle cx="70" cy="70" r="54" fill="none" stroke="${c}" stroke-width="1.2"/>
        <circle cx="70" cy="70" r="36" fill="none" stroke="${c}" stroke-width="1.5" stroke-dasharray="3 3"/>
        <line x1="22" y1="54" x2="118" y2="54" stroke="${c}" stroke-width="1.5"/>
        <line x1="22" y1="86" x2="118" y2="86" stroke="${c}" stroke-width="1.5"/>
        <polygon points="70,60 73,68 81,68 75,73 77,80 70,76 63,80 65,73 59,68 67,68" fill="${c}"/>
      </svg>`;

    default:
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><circle cx="50" cy="50" r="40" fill="${c}"/></svg>`;
  }
}

export function ornamentSvgToDataUrl(ornamentId: string, color: string): string {
  const svg = generateOrnamentSvg(ornamentId, color);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
