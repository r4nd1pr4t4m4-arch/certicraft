export type FontCategory = 'Serif Formal' | 'Sans Modern' | 'Script / Kaligrafi' | 'Klasik';

export interface CuratedFontDef {
  family: string;
  category: FontCategory;
  weights: string; // Google Fonts axis spec
}

export const CURATED_GOOGLE_FONTS: CuratedFontDef[] = [
  // Serif Formal
  { family: 'Playfair Display', category: 'Serif Formal', weights: 'ital,wght@0,400;0,600;0,700;1,400;1,700' },
  { family: 'Merriweather', category: 'Serif Formal', weights: 'ital,wght@0,400;0,700;1,400;1,700' },
  { family: 'Lora', category: 'Serif Formal', weights: 'ital,wght@0,400;0,600;0,700;1,400;1,700' },
  { family: 'EB Garamond', category: 'Serif Formal', weights: 'ital,wght@0,400;0,600;0,700;1,400;1,700' },
  { family: 'Crimson Pro', category: 'Serif Formal', weights: 'ital,wght@0,400;0,600;0,700;1,400' },

  // Sans Modern
  { family: 'Plus Jakarta Sans', category: 'Sans Modern', weights: 'ital,wght@0,400;0,500;0,600;0,700;1,400;1,700' },
  { family: 'Montserrat', category: 'Sans Modern', weights: 'ital,wght@0,400;0,600;0,700;1,400;1,700' },
  { family: 'Poppins', category: 'Sans Modern', weights: 'ital,wght@0,400;0,600;0,700;1,400;1,700' },
  { family: 'DM Sans', category: 'Sans Modern', weights: 'ital,wght@0,400;0,600;0,700;1,400;1,700' },
  { family: 'Manrope', category: 'Sans Modern', weights: 'wght@400;600;700' },

  // Script / Kaligrafi
  { family: 'Great Vibes', category: 'Script / Kaligrafi', weights: 'wght@400' },
  { family: 'Alex Brush', category: 'Script / Kaligrafi', weights: 'wght@400' },
  { family: 'Allura', category: 'Script / Kaligrafi', weights: 'wght@400' },
  { family: 'Pinyon Script', category: 'Script / Kaligrafi', weights: 'wght@400' },
  { family: 'Sacramento', category: 'Script / Kaligrafi', weights: 'wght@400' },

  // Klasik
  { family: 'Cinzel', category: 'Klasik', weights: 'wght@400;600;700' },
  { family: 'Cormorant Garamond', category: 'Klasik', weights: 'ital,wght@0,400;0,600;0,700;1,400;1,700' },
  { family: 'Libre Baskerville', category: 'Klasik', weights: 'ital,wght@0,400;0,700;1,400' },
];

const loadedGoogleFamilies = new Set<string>(['Plus Jakarta Sans']);

export async function loadGoogleFontOnDemand(family: string): Promise<void> {
  if (!family || loadedGoogleFamilies.has(family)) return;
  const def = CURATED_GOOGLE_FONTS.find((f) => f.family === family);
  if (!def) return;

  loadedGoogleFamilies.add(family);
  const encodedFamily = def.family.replace(/\s+/g, '+');
  const href = `https://fonts.googleapis.com/css2?family=${encodedFamily}:${def.weights}&display=swap`;

  if (!document.querySelector(`link[data-cc-font="${def.family}"]`)) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.setAttribute('data-cc-font', def.family);
    document.head.appendChild(link);
  }

  try {
    await Promise.race([
      Promise.all([
        document.fonts.load(`400 24px "${def.family}"`),
        document.fonts.load(`700 24px "${def.family}"`),
      ]),
      new Promise((resolve) => setTimeout(resolve, 2500)),
    ]);
  } catch {
    // Fallback gracefully if offline
  }
}

export async function ensureFontsLoaded(families: string[]): Promise<void> {
  const unique = Array.from(new Set(families.filter(Boolean)));
  await Promise.all(unique.map((f) => loadGoogleFontOnDemand(f)));
  try {
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2500))]);
  } catch {
    // Ignore
  }
}
