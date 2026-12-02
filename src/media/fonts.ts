// Gestion des polices : catalogue complet Google Fonts (chargées à la demande),
// polices installées sur l'ordinateur (Chrome/Edge) et polices importées (.ttf, .otf, .woff…).

export interface FontEntry {
  family: string;
  category: 'sans-serif' | 'serif' | 'display' | 'handwriting' | 'monospace' | 'local' | 'custom';
  flags: number;
  minWeight: number;
}

const CATS: FontEntry['category'][] = ['sans-serif', 'serif', 'display', 'handwriting', 'monospace'];
export const CATEGORY_FR: Record<FontEntry['category'], string> = {
  'sans-serif': 'Sans empattement',
  serif: 'Avec empattement',
  display: 'Affiche',
  handwriting: 'Manuscrite',
  monospace: 'Machine à écrire',
  local: 'Sur mon ordinateur',
  custom: 'Importées',
};

let google: FontEntry[] | null = null;
let googleByName = new Map<string, FontEntry>();
let loadingCatalog: Promise<FontEntry[]> | null = null;
const localFonts: FontEntry[] = [];
const customFonts: FontEntry[] = [];
const injected = new Set<string>();

export function loadFontCatalog(): Promise<FontEntry[]> {
  if (google) return Promise.resolve(google);
  if (!loadingCatalog) {
    loadingCatalog = fetch(new URL('data/fonts.json', document.baseURI).href)
      .then((r) => r.json() as Promise<[string, number, number, number][]>)
      .then((rows) => {
        google = rows.map(([family, cat, flags, minWeight]) => ({ family, category: CATS[cat], flags, minWeight }));
        googleByName = new Map(google.map((f) => [f.family, f]));
        return google;
      })
      .catch((e) => {
        loadingCatalog = null;
        throw e;
      });
  }
  return loadingCatalog;
}

export const allFonts = () => [...customFonts, ...localFonts, ...(google ?? [])];
export const isGoogleFont = (family: string) => googleByName.has(family);

function cssUrl(f: FontEntry, text?: string) {
  const name = f.family.replace(/ /g, '+');
  const tuples: string[] = [];
  if (f.flags & 1) tuples.push('0,400');
  if (f.flags & 4) tuples.push('0,700');
  if (f.flags & 2) tuples.push('1,400');
  if (f.flags & 8) tuples.push('1,700');
  let spec = '';
  if (tuples.length > 1) spec = `:ital,wght@${tuples.sort().join(';')}`;
  else if (!(f.flags & 1)) spec = `:wght@${f.minWeight}`;
  const t = text ? `&text=${encodeURIComponent(text)}` : '';
  return `https://fonts.googleapis.com/css2?family=${name}${spec}&display=swap${t}`;
}

function inject(href: string) {
  if (injected.has(href)) return;
  injected.add(href);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
}

/** Charge une police (Google) si besoin, avant de l'utiliser sur le canevas. */
export async function ensureFontLoaded(family: string) {
  if (customFonts.some((f) => f.family === family) || localFonts.some((f) => f.family === family)) return;
  await loadFontCatalog().catch(() => null);
  const f = googleByName.get(family);
  if (!f) return;
  inject(cssUrl(f));
  await Promise.all([
    document.fonts.load(`400 32px "${family}"`),
    document.fonts.load(`700 32px "${family}"`),
  ]).catch(() => undefined);
}

/** Aperçu léger : ne télécharge que les lettres du nom de la police. */
export function loadPreview(family: string) {
  const f = googleByName.get(family);
  if (f) inject(cssUrl(f, family));
}

/** Polices installées sur l'ordinateur (Chrome / Edge, avec autorisation). */
export async function loadLocalFonts(): Promise<number> {
  const w = window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> };
  if (!w.queryLocalFonts) throw new Error("Ton navigateur ne permet pas de lister les polices installées (essaie Chrome ou Edge).");
  const list = await w.queryLocalFonts();
  const families = [...new Set(list.map((f) => f.family))].sort((a, b) => a.localeCompare(b));
  localFonts.length = 0;
  localFonts.push(...families.map((family) => ({ family, category: 'local' as const, flags: 15, minWeight: 400 })));
  return localFonts.length;
}

/** Enregistre une police importée (fichier .ttf, .otf, .woff, .woff2). */
export async function registerFontFile(family: string, file: Blob) {
  const face = new FontFace(family, await file.arrayBuffer());
  await face.load();
  document.fonts.add(face);
  if (!customFonts.some((f) => f.family === family)) customFonts.unshift({ family, category: 'custom', flags: 15, minWeight: 400 });
}
