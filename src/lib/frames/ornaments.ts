import { generateExtendedOrnamentSvg } from './ornament-svgs';

export type OrnamentCategory = 'segel' | 'pita' | 'pembatas' | 'sudut' | 'budaya';

export interface OrnamentCategoryDef {
  id: 'all' | OrnamentCategory;
  label: string;
}

export const ORNAMENT_CATEGORIES: OrnamentCategoryDef[] = [
  { id: 'all', label: 'Semua' },
  { id: 'segel', label: 'Segel' },
  { id: 'pita', label: 'Pita' },
  { id: 'pembatas', label: 'Pembatas' },
  { id: 'sudut', label: 'Sudut' },
  { id: 'budaya', label: 'Motif' },
];

export interface VectorOrnamentDef {
  id: string;
  name: string;
  category: OrnamentCategory;
  keywords: string[];
  defaultColor: string;
  defaultWidth: number;
  defaultHeight: number;
}

export const VECTOR_ORNAMENTS: VectorOrnamentDef[] = [
  // === 1. SEGEL, STEMPEL & LENCANA (10) ===
  {
    id: 'seal-medal',
    name: 'Segel Medali',
    category: 'segel',
    keywords: ['segel', 'medali', 'bintang', 'resmi', 'cap'],
    defaultColor: '#B48A3E',
    defaultWidth: 112,
    defaultHeight: 112,
  },
  {
    id: 'official-stamp',
    name: 'Stempel Lingkar',
    category: 'segel',
    keywords: ['stempel', 'cap', 'lingkar', 'resmi', 'instansi'],
    defaultColor: '#1E3A5F',
    defaultWidth: 116,
    defaultHeight: 116,
  },
  {
    id: 'wax-seal-official',
    name: 'Segel Wax Resmi',
    category: 'segel',
    keywords: ['segel', 'wax', 'lilin', 'emas', 'bintang', 'resmi'],
    defaultColor: '#991B1B',
    defaultWidth: 112,
    defaultHeight: 112,
  },
  {
    id: 'gold-scallop-seal',
    name: 'Segel Gerigi Emas',
    category: 'segel',
    keywords: ['segel', 'gerigi', 'emas', 'seal', 'penghargaan'],
    defaultColor: '#B48A3E',
    defaultWidth: 114,
    defaultHeight: 114,
  },
  {
    id: 'oval-agency-stamp',
    name: 'Stempel Oval',
    category: 'segel',
    keywords: ['stempel', 'oval', 'cap', 'instansi', 'lembaga'],
    defaultColor: '#1E3A5F',
    defaultWidth: 152,
    defaultHeight: 92,
  },
  {
    id: 'double-ring-stamp',
    name: 'Stempel Rangkap',
    category: 'segel',
    keywords: ['stempel', 'cincin', 'rangkap', 'ganda', 'resmi'],
    defaultColor: '#1E3A5F',
    defaultWidth: 116,
    defaultHeight: 116,
  },
  {
    id: 'shield-crest-badge',
    name: 'Lencana Perisai',
    category: 'segel',
    keywords: ['lencana', 'perisai', 'shield', 'crest', 'lambang'],
    defaultColor: '#1D4ED8',
    defaultWidth: 104,
    defaultHeight: 120,
  },
  {
    id: 'octagram-official-badge',
    name: 'Lencana Bintang 8',
    category: 'segel',
    keywords: ['lencana', 'bintang', 'delapan', 'oktagram', 'segel'],
    defaultColor: '#0F766E',
    defaultWidth: 112,
    defaultHeight: 112,
  },
  {
    id: 'verified-check-seal',
    name: 'Cap Terverifikasi',
    category: 'segel',
    keywords: ['cap', 'centang', 'verifikasi', 'asli', 'autentik'],
    defaultColor: '#047857',
    defaultWidth: 108,
    defaultHeight: 108,
  },
  {
    id: 'sunburst-prestige-seal',
    name: 'Segel Sunburst',
    category: 'segel',
    keywords: ['segel', 'sunburst', 'matahari', 'prestasi', 'emas'],
    defaultColor: '#B48A3E',
    defaultWidth: 114,
    defaultHeight: 114,
  },

  // === 2. PITA, MEDALI & KARANGAN LAUREL (10) ===
  {
    id: 'award-ribbon',
    name: 'Pita Penghargaan',
    category: 'pita',
    keywords: ['pita', 'penghargaan', 'medali', 'bintang', 'juara'],
    defaultColor: '#1D4ED8',
    defaultWidth: 108,
    defaultHeight: 136,
  },
  {
    id: 'corner-laurel',
    name: 'Karangan Daun',
    category: 'pita',
    keywords: ['karangan', 'daun', 'laurel', 'bintang', 'prestasi'],
    defaultColor: '#0F766E',
    defaultWidth: 128,
    defaultHeight: 110,
  },
  {
    id: 'classic-hanging-medal',
    name: 'Medali Tali',
    category: 'pita',
    keywords: ['medali', 'tali', 'juara', 'olimpiade', 'lomba'],
    defaultColor: '#B48A3E',
    defaultWidth: 104,
    defaultHeight: 132,
  },
  {
    id: 'double-laurel-wreath',
    name: 'Laurel Ganda',
    category: 'pita',
    keywords: ['laurel', 'ganda', 'karangan', 'daun', 'akademik'],
    defaultColor: '#0F766E',
    defaultWidth: 140,
    defaultHeight: 130,
  },
  {
    id: 'curved-banner-ribbon',
    name: 'Pita Spanduk',
    category: 'pita',
    keywords: ['pita', 'spanduk', 'banner', 'lengkung', 'judul'],
    defaultColor: '#1E3A5F',
    defaultWidth: 280,
    defaultHeight: 78,
  },
  {
    id: 'horizontal-tail-ribbon',
    name: 'Pita Ekor Ganda',
    category: 'pita',
    keywords: ['pita', 'ekor', 'label', 'banner', 'horizontal'],
    defaultColor: '#B48A3E',
    defaultWidth: 260,
    defaultHeight: 56,
  },
  {
    id: 'diagonal-corner-ribbon',
    name: 'Pita Sudut',
    category: 'pita',
    keywords: ['pita', 'sudut', 'diagonal', 'pojok', 'label'],
    defaultColor: '#1D4ED8',
    defaultWidth: 116,
    defaultHeight: 116,
  },
  {
    id: 'prestige-crown',
    name: 'Mahkota Prestasi',
    category: 'pita',
    keywords: ['mahkota', 'crown', 'juara', 'raja', 'prestasi'],
    defaultColor: '#B48A3E',
    defaultWidth: 116,
    defaultHeight: 84,
  },
  {
    id: 'competition-rosette',
    name: 'Roset Kompetisi',
    category: 'pita',
    keywords: ['roset', 'pita', 'kompetisi', 'lomba', 'terbaik'],
    defaultColor: '#991B1B',
    defaultWidth: 108,
    defaultHeight: 142,
  },
  {
    id: 'minimal-trophy-cup',
    name: 'Piala Prestasi',
    category: 'pita',
    keywords: ['piala', 'trophy', 'juara', 'pemenang', 'lomba'],
    defaultColor: '#B48A3E',
    defaultWidth: 104,
    defaultHeight: 114,
  },

  // === 3. GARIS PEMBATAS & AKSEN JUDUL (10) ===
  {
    id: 'classic-divider',
    name: 'Pembatas Klasik',
    category: 'pembatas',
    keywords: ['pembatas', 'garis', 'klasik', 'divider', 'berlian'],
    defaultColor: '#A67C37',
    defaultWidth: 320,
    defaultHeight: 28,
  },
  {
    id: 'star-crest',
    name: 'Bintang Prestasi',
    category: 'pembatas',
    keywords: ['bintang', 'prestasi', 'tiga', 'aksen', 'judul'],
    defaultColor: '#B48A3E',
    defaultWidth: 120,
    defaultHeight: 44,
  },
  {
    id: 'diamond-twin-divider',
    name: 'Garis Berlian',
    category: 'pembatas',
    keywords: ['pembatas', 'berlian', 'ganda', 'garis', 'divider'],
    defaultColor: '#A67C37',
    defaultWidth: 320,
    defaultHeight: 32,
  },
  {
    id: 'calligraphy-swirl-divider',
    name: 'Aksen Swirl',
    category: 'pembatas',
    keywords: ['swirl', 'kaligrafi', 'lengkung', 'pembatas', 'klasik'],
    defaultColor: '#B48A3E',
    defaultWidth: 320,
    defaultHeight: 40,
  },
  {
    id: 'leaf-symmetrical-divider',
    name: 'Pembatas Daun',
    category: 'pembatas',
    keywords: ['daun', 'pembatas', 'simetris', 'botanical', 'divider'],
    defaultColor: '#0F766E',
    defaultWidth: 320,
    defaultHeight: 36,
  },
  {
    id: 'art-deco-divider',
    name: 'Pembatas Deco',
    category: 'pembatas',
    keywords: ['art deco', 'geometris', 'pembatas', 'modern', 'garis'],
    defaultColor: '#1E3A5F',
    defaultWidth: 320,
    defaultHeight: 32,
  },
  {
    id: 'editorial-arrow-accent',
    name: 'Panah Editorial',
    category: 'pembatas',
    keywords: ['panah', 'editorial', 'garis', 'minimalis', 'pembatas'],
    defaultColor: '#334155',
    defaultWidth: 320,
    defaultHeight: 26,
  },
  {
    id: 'soft-wave-divider',
    name: 'Gelombang Halus',
    category: 'pembatas',
    keywords: ['gelombang', 'wave', 'halus', 'pembatas', 'modern'],
    defaultColor: '#0F766E',
    defaultWidth: 320,
    defaultHeight: 28,
  },
  {
    id: 'geometric-dot-divider',
    name: 'Titik Geometris',
    category: 'pembatas',
    keywords: ['titik', 'dot', 'geometris', 'minimalis', 'pembatas'],
    defaultColor: '#4F46E5',
    defaultWidth: 320,
    defaultHeight: 22,
  },
  {
    id: 'ribbon-subtitle-accent',
    name: 'Bingkai Subjudul',
    category: 'pembatas',
    keywords: ['subjudul', 'bingkai', 'pita', 'aksen', 'kotak'],
    defaultColor: '#B48A3E',
    defaultWidth: 320,
    defaultHeight: 46,
  },

  // === 4. ORNAMEN SUDUT & DEKORASI BINGKAI (9) ===
  {
    id: 'victorian-corner',
    name: 'Sudut Victoria',
    category: 'sudut',
    keywords: ['sudut', 'victoria', 'klasik', 'pojok', 'bingkai'],
    defaultColor: '#B48A3E',
    defaultWidth: 96,
    defaultHeight: 96,
  },
  {
    id: 'art-deco-corner',
    name: 'Sudut Art Deco',
    category: 'sudut',
    keywords: ['sudut', 'art deco', 'geometris', 'siku', 'bingkai'],
    defaultColor: '#1E3A5F',
    defaultWidth: 96,
    defaultHeight: 96,
  },
  {
    id: 'floral-classic-corner',
    name: 'Sudut Floral',
    category: 'sudut',
    keywords: ['sudut', 'bunga', 'floral', 'daun', 'klasik'],
    defaultColor: '#A67C37',
    defaultWidth: 96,
    defaultHeight: 96,
  },
  {
    id: 'minimal-arc-corner',
    name: 'Sudut Lengkung',
    category: 'sudut',
    keywords: ['sudut', 'lengkung', 'minimal', 'modern', 'pojok'],
    defaultColor: '#0F766E',
    defaultWidth: 96,
    defaultHeight: 96,
  },
  {
    id: 'kawung-corner-accent',
    name: 'Sudut Kawung',
    category: 'sudut',
    keywords: ['sudut', 'kawung', 'batik', 'nusantara', 'pojok'],
    defaultColor: '#7C2D12',
    defaultWidth: 96,
    defaultHeight: 96,
  },
  {
    id: 'arabesque-corner-accent',
    name: 'Sudut Arabesque',
    category: 'sudut',
    keywords: ['sudut', 'arabesque', 'islami', 'geometris', 'bingkai'],
    defaultColor: '#0F766E',
    defaultWidth: 96,
    defaultHeight: 96,
  },
  {
    id: 'double-ribbon-corner',
    name: 'Sudut Pita Ganda',
    category: 'sudut',
    keywords: ['sudut', 'pita', 'ganda', 'pojok', 'modern'],
    defaultColor: '#1D4ED8',
    defaultWidth: 96,
    defaultHeight: 96,
  },
  {
    id: 'diamond-sym-corner',
    name: 'Sudut Berlian',
    category: 'sudut',
    keywords: ['sudut', 'berlian', 'simetris', 'bingkai', 'pojok'],
    defaultColor: '#B48A3E',
    defaultWidth: 96,
    defaultHeight: 96,
  },
  {
    id: 'side-frame-bracket',
    name: 'Bingkai Samping',
    category: 'sudut',
    keywords: ['samping', 'bracket', 'kurung', 'bingkai', 'aksen'],
    defaultColor: '#A67C37',
    defaultWidth: 44,
    defaultHeight: 164,
  },

  // === 5. MOTIF AKADEMIK, ISLAMI & NUSANTARA (9) ===
  {
    id: 'graduation-cap',
    name: 'Toga Kelulusan',
    category: 'budaya',
    keywords: ['toga', 'wisuda', 'kelulusan', 'akademik', 'kampus'],
    defaultColor: '#1E3A5F',
    defaultWidth: 120,
    defaultHeight: 86,
  },
  {
    id: 'academic-book-quill',
    name: 'Buku & Pena',
    category: 'budaya',
    keywords: ['buku', 'pena', 'quill', 'akademik', 'pendidikan'],
    defaultColor: '#1E3A5F',
    defaultWidth: 122,
    defaultHeight: 96,
  },
  {
    id: 'torch-of-knowledge',
    name: 'Obor Ilmu',
    category: 'budaya',
    keywords: ['obor', 'ilmu', 'api', 'akademik', 'pendidikan'],
    defaultColor: '#B48A3E',
    defaultWidth: 88,
    defaultHeight: 120,
  },
  {
    id: 'rub-el-hizb-star',
    name: 'Rub El Hizb',
    category: 'budaya',
    keywords: ['islami', 'rub el hizb', 'bintang', 'kaligrafi', 'delapan'],
    defaultColor: '#0F766E',
    defaultWidth: 108,
    defaultHeight: 108,
  },
  {
    id: 'dome-crescent-emblem',
    name: 'Kubah & Sabit',
    category: 'budaya',
    keywords: ['kubah', 'masjid', 'bulan sabit', 'islami', 'keagamaan'],
    defaultColor: '#047857',
    defaultWidth: 104,
    defaultHeight: 112,
  },
  {
    id: 'arabesque-medallion',
    name: 'Medali Arabesque',
    category: 'budaya',
    keywords: ['arabesque', 'islami', 'medali', 'kaligrafi', 'pola'],
    defaultColor: '#0F766E',
    defaultWidth: 112,
    defaultHeight: 112,
  },
  {
    id: 'gunungan-wayang-modern',
    name: 'Gunungan Modern',
    category: 'budaya',
    keywords: ['gunungan', 'wayang', 'jawa', 'nusantara', 'budaya'],
    defaultColor: '#7C2D12',
    defaultWidth: 96,
    defaultHeight: 128,
  },
  {
    id: 'mega-mendung-motif',
    name: 'Mega Mendung',
    category: 'budaya',
    keywords: ['mega mendung', 'cirebon', 'batik', 'awan', 'nusantara'],
    defaultColor: '#1D4ED8',
    defaultWidth: 168,
    defaultHeight: 68,
  },
  {
    id: 'songket-diamond-emblem',
    name: 'Tenun Songket',
    category: 'budaya',
    keywords: ['songket', 'tenun', 'berlian', 'nusantara', 'melayu'],
    defaultColor: '#92400E',
    defaultWidth: 150,
    defaultHeight: 100,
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

    default: {
      const extended = generateExtendedOrnamentSvg(ornamentId, c);
      if (extended) return extended;
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><circle cx="50" cy="50" r="40" fill="${c}"/></svg>`;
    }
  }
}

export function ornamentSvgToDataUrl(ornamentId: string, color: string): string {
  const svg = generateOrnamentSvg(ornamentId, color);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
