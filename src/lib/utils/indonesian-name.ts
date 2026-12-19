/**
 * Normalisasi Nama & Gelar Akademik/Kehormatan Indonesia (sesuai kaidah EYD / KBBI).
 * Mempertahankan kapitalisasi baku gelar depan & belakang meski input berupa HURUF KAPITAL SEMUA
 * atau huruf kecil semua dari spreadsheet Excel/CSV.
 */

const CANONICAL_TITLES: Record<string, string> = {
  // Gelar Depan / Kehormatan
  'prof.': 'Prof.',
  'prof': 'Prof.',
  'ir.': 'Ir.',
  'ir': 'Ir.',
  'drg.': 'drg.',
  'drg': 'drg.',
  'h.': 'H.',
  'hj.': 'Hj.',
  'k.h.': 'K.H.',
  'kh.': 'K.H.',
  'kh': 'K.H.',
  'tgk.': 'Tgk.',
  'pdt.': 'Pdt.',
  'rm.': 'Rm.',
  'ust.': 'Ust.',
  'ustadz': 'Ustadz',
  'ustadzah': 'Ustadzah',
  'brigjen': 'Brigjen',
  'mayjen': 'Mayjen',
  'letjen': 'Letjen',
  'jend.': 'Jend.',
  'kol.': 'Kol.',
  'letkol.': 'Letkol.',
  'akbp': 'AKBP',
  'kombes': 'Kombes',
  'irjen': 'Irjen',
  'komjen': 'Komjen',
  'ipda': 'Ipda',
  'iptu': 'Iptu',
  'akp': 'AKP',

  // Diploma & Sarjana Terapan
  'a.md.': 'A.Md.',
  'a.md': 'A.Md.',
  'amd.': 'A.Md.',
  'a.md.kom.': 'A.Md.Kom.',
  'a.md.kom': 'A.Md.Kom.',
  'a.md.keb.': 'A.Md.Keb.',
  'a.md.keb': 'A.Md.Keb.',
  'a.md.kep.': 'A.Md.Kep.',
  'a.md.kep': 'A.Md.Kep.',
  'a.md.t.': 'A.Md.T.',
  'a.md.ak.': 'A.Md.Ak.',
  'a.md.farm.': 'A.Md.Farm.',
  's.tr.kom.': 'S.Tr.Kom.',
  's.tr.kom': 'S.Tr.Kom.',
  's.tr.t.': 'S.Tr.T.',
  's.tr.kes.': 'S.Tr.Kes.',
  's.tr.keb.': 'S.Tr.Keb.',
  's.tr.kep.': 'S.Tr.Kep.',
  's.tr.ak.': 'S.Tr.Ak.',
  's.tr.par.': 'S.Tr.Par.',

  // Sarjana (S1)
  's.pd.': 'S.Pd.',
  's.pd': 'S.Pd.',
  'spd.': 'S.Pd.',
  's.pd.i.': 'S.Pd.I.',
  's.pd.i': 'S.Pd.I.',
  's.kom.': 'S.Kom.',
  's.kom': 'S.Kom.',
  'skom.': 'S.Kom.',
  's.t.': 'S.T.',
  's.t': 'S.T.',
  's.e.': 'S.E.',
  's.e': 'S.E.',
  's.h.': 'S.H.',
  's.h': 'S.H.',
  's.si.': 'S.Si.',
  's.si': 'S.Si.',
  's.sos.': 'S.Sos.',
  's.sos': 'S.Sos.',
  's.psi.': 'S.Psi.',
  's.psi': 'S.Psi.',
  's.ked.': 'S.Ked.',
  's.ked': 'S.Ked.',
  's.farm.': 'S.Farm.',
  's.farm': 'S.Farm.',
  's.ag.': 'S.Ag.',
  's.ag': 'S.Ag.',
  's.sn.': 'S.Sn.',
  's.sn': 'S.Sn.',
  's.gz.': 'S.Gz.',
  's.gz': 'S.Gz.',
  's.kep.': 'S.Kep.',
  's.kep': 'S.Kep.',
  's.keb.': 'S.Keb.',
  's.keb': 'S.Keb.',
  's.ip.': 'S.IP.',
  's.i.p.': 'S.I.P.',
  's.i.kom.': 'S.I.Kom.',
  's.i.kom': 'S.I.Kom.',
  's.ik.': 'S.IK.',
  's.ak.': 'S.Ak.',
  's.ak': 'S.Ak.',
  's.ab.': 'S.AB.',
  's.ap.': 'S.AP.',
  's.k.m.': 'S.K.M.',
  's.km.': 'S.K.M.',
  'skm': 'S.K.M.',
  's.pt.': 'S.Pt.',
  's.p.': 'S.P.',
  's.pi.': 'S.Pi.',
  's.hut.': 'S.Hut.',
  's.hum.': 'S.Hum.',
  's.fil.': 'S.Fil.',
  's.th.': 'S.Th.',
  's.ds.': 'S.Ds.',
  's.par.': 'S.Par.',
  's.or.': 'S.Or.',
  's.stat.': 'S.Stat.',
  's.mat.': 'S.Mat.',
  's.bio.': 'S.Bio.',
  's.kim.': 'S.Kim.',
  's.fis.': 'S.Fis.',
  's.ars.': 'S.Ars.',
  's.p.w.k.': 'S.P.W.K.',
  's.tp.': 'S.TP.',
  's.kh.': 'S.KH.',
  's.kg.': 'S.KG.',
  's.s.': 'S.S.',
  'b.sc.': 'B.Sc.',
  'b.sc': 'B.Sc.',
  'b.a.': 'B.A.',
  'b.eng.': 'B.Eng.',
  'b.b.a.': 'B.B.A.',

  // Magister (S2)
  'm.pd.': 'M.Pd.',
  'm.pd': 'M.Pd.',
  'mpd.': 'M.Pd.',
  'm.pd.i.': 'M.Pd.I.',
  'm.kom.': 'M.Kom.',
  'm.kom': 'M.Kom.',
  'm.t.': 'M.T.',
  'm.t': 'M.T.',
  'm.si.': 'M.Si.',
  'm.si': 'M.Si.',
  'm.m.': 'M.M.',
  'm.m': 'M.M.',
  'm.h.': 'M.H.',
  'm.h': 'M.H.',
  'm.sc.': 'M.Sc.',
  'm.sc': 'M.Sc.',
  'm.eng.': 'M.Eng.',
  'm.eng': 'M.Eng.',
  'm.b.a.': 'M.B.A.',
  'mba': 'M.B.A.',
  'm.kn.': 'M.Kn.',
  'm.kn': 'M.Kn.',
  'm.psi.': 'M.Psi.',
  'm.psi': 'M.Psi.',
  'm.kes.': 'M.Kes.',
  'm.kes': 'M.Kes.',
  'm.k.m.': 'M.K.M.',
  'm.km.': 'M.K.M.',
  'm.a.': 'M.A.',
  'm.ag.': 'M.Ag.',
  'm.sn.': 'M.Sn.',
  'm.ak.': 'M.Ak.',
  'm.hum.': 'M.Hum.',
  'm.farm.': 'M.Farm.',
  'm.ars.': 'M.Ars.',
  'm.stat.': 'M.Stat.',
  'm.i.kom.': 'M.I.Kom.',
  'm.ap.': 'M.AP.',
  'm.ab.': 'M.AB.',
  'm.p.': 'M.P.',
  'm.pt.': 'M.Pt.',
  'm.or.': 'M.Or.',
  'm.th.': 'M.Th.',
  'm.fil.': 'M.Fil.',
  'll.m.': 'LL.M.',
  'llm': 'LL.M.',

  // Doktor (S3) & Profesi / Spesialis
  'ph.d.': 'Ph.D.',
  'ph.d': 'Ph.D.',
  'phd': 'Ph.D.',
  'ed.d.': 'Ed.D.',
  'd.b.a.': 'D.B.A.',
  'apt.': 'Apt.',
  'apt': 'Apt.',
  'ns.': 'Ns.',
  'gr.': 'Gr.',
  'ak.': 'Ak.',
  'ca.': 'CA.',
  'cpa.': 'CPA.',
  'cfa.': 'CFA.',
  'c.h.': 'C.H.',
  'c.ht.': 'C.Ht.',
  'se.': 'S.E.',
  'sh.': 'S.H.',
  'st.': 'S.T.',
  'mm.': 'M.M.',
  'mt.': 'M.T.',
  'sp.a.': 'Sp.A.',
  'sp.a': 'Sp.A.',
  'sp.pd.': 'Sp.PD.',
  'sp.pd': 'Sp.PD.',
  'sp.og.': 'Sp.OG.',
  'sp.og': 'Sp.OG.',
  'sp.b.': 'Sp.B.',
  'sp.jp.': 'Sp.JP.',
  'sp.m.': 'Sp.M.',
  'sp.s.': 'Sp.S.',
  'sp.n.': 'Sp.N.',
  'sp.p.': 'Sp.P.',
  'sp.tht.': 'Sp.THT.',
  'sp.kk.': 'Sp.KK.',
  'sp.dv.': 'Sp.DV.',
  'sp.kj.': 'Sp.KJ.',
  'sp.an.': 'Sp.An.',
  'sp.rad.': 'Sp.Rad.',
  'sp.pk.': 'Sp.PK.',
  'sp.pa.': 'Sp.PA.',
  'sp.ot.': 'Sp.OT.',
  'sp.u.': 'Sp.U.',
  'sp.bs.': 'Sp.BS.',
  'sp.btkv.': 'Sp.BTKV.',
};

const LOWERCASE_PARTICLES = new Set(['bin', 'binti', 'bt', 'bt.', 'van', 'von', 'de', 'da', 'di', 'la', 'del', 'der']);
const ROMAN_NUMERALS = new Set(['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x']);

function titleCaseWord(word: string): string {
  if (!word) return word;
  // Tangani tanda hubung seperti Al-Qadri, Dwi-Putra
  if (word.includes('-')) {
    return word
      .split('-')
      .map((part, idx) => {
        const lower = part.toLowerCase();
        if (idx === 0 && (lower === 'al' || lower === 'el')) return 'Al';
        return titleCaseWord(part);
      })
      .join('-');
  }
  // Tangani apostrof seperti Ma'ruf, D'Angelo
  if (word.includes("'")) {
    return word
      .split("'")
      .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : ''))
      .join("'");
  }
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

function normalizeToken(token: string, tokenIndex: number): string {
  // Pisahkan tanda baca koma/titik koma di akhir agar bisa dipasang ulang
  const match = token.match(/^([^,;]+)([,;]*)$/);
  if (!match) return token;
  const core = match[1];
  const trailing = match[2];
  const lower = core.toLowerCase();

  // Kasus khusus: "dr." (dokter) vs "Dr." (Doktor) — pertahankan "dr." jika input memang huruf kecil "dr."
  if (lower === 'dr.' || lower === 'dr') {
    if (core === 'dr.' || core === 'dr') {
      return `dr.${trailing}`;
    }
    return `Dr.${trailing}`;
  }

  // Cek kamus gelar resmi
  if (CANONICAL_TITLES[lower]) {
    return `${CANONICAL_TITLES[lower]}${trailing}`;
  }

  // Cek gelar singkatan umum yang tidak masuk kamus (mis. "S.Tr.Ab.", "M.Tr.Kom.")
  if (/^[a-z]{1,2}\.[a-z]{1,4}(\.[a-z]{1,4})*\.?$/i.test(core)) {
    const parts = core.replace(/\.$/, '').split('.');
    const formatted = parts
      .map((p) => {
        if (p.length <= 2 && /^(ip|km|ab|ap|kh|kg|tp|pd|og|jp|kk|dv|kj|pk|pa|ot|bs|ik)$/i.test(p)) {
          return p.toUpperCase();
        }
        return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
      })
      .join('.');
    return `${formatted}.${trailing}`;
  }

  // Partikel nama tengah (bin, binti, van, de) — jangan di-lowercase jika kata pertama
  if (tokenIndex > 0 && LOWERCASE_PARTICLES.has(lower)) {
    return `${lower}${trailing}`;
  }

  // Angka Romawi generasi (mis. "II", "III")
  if (tokenIndex > 0 && ROMAN_NUMERALS.has(lower)) {
    return `${lower.toUpperCase()}${trailing}`;
  }

  // Inisial 1 huruf dengan titik (mis. "M.", "A.")
  if (/^[a-z]\.$/i.test(core)) {
    return `${core.toUpperCase()}${trailing}`;
  }

  return `${titleCaseWord(core)}${trailing}`;
}

/**
 * Merapikan spasi, tanda koma gelar, dan kapitalisasi nama beserta gelar akademik Indonesia.
 */
export function normalizeIndonesianName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s+,/g, ',')
    .replace(/,([^\s])/g, ', $1');
  if (!cleaned) return '';

  const tokens = cleaned.split(' ');
  return tokens.map((tok, idx) => normalizeToken(tok, idx)).join(' ');
}

/**
 * Mendeteksi apakah key variabel kemungkinan besar berisi nama orang / penerima.
 */
export function isLikelyNameKey(key: string): boolean {
  const k = key.toLowerCase();
  return (
    k.includes('nama') ||
    k.includes('name') ||
    k.includes('peserta') ||
    k.includes('penerima') ||
    k.includes('penandatangan') ||
    k.includes('ketua') ||
    k.includes('direktur') ||
    k.includes('rektor') ||
    k.includes('kepala')
  );
}
