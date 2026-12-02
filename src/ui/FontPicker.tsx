// Sélecteur de police : catalogue Google complet, polices installées, polices importées.

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, Upload, X } from 'lucide-react';
import { CATEGORY_FR, allFonts, loadFontCatalog, loadLocalFonts, loadPreview, type FontEntry } from '../media/fonts';
import { importFiles, pickFiles } from '../persist/session';
import { toast } from '../state/store';

const CATS: (FontEntry['category'] | 'all')[] = ['all', 'sans-serif', 'serif', 'display', 'handwriting', 'monospace', 'local', 'custom'];

function FontRow({ f, active, onPick }: { f: FontEntry; active: boolean; onPick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || f.category === 'local' || f.category === 'custom') return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        loadPreview(f.family);
        io.disconnect();
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, [f]);
  return (
    <button ref={ref} className={`font-row ${active ? 'active' : ''}`} onClick={onPick} style={{ fontFamily: `"${f.family}", system-ui` }}>
      <span>{f.family}</span>
      <small>{CATEGORY_FR[f.category]}</small>
    </button>
  );
}

export function FontPicker({ value, onChange }: { value: string; onChange: (family: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<(typeof CATS)[number]>('all');
  const [limit, setLimit] = useState(150);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (open) loadFontCatalog().then(() => setVersion((v) => v + 1)).catch(() => toast('Catalogue de polices indisponible (hors ligne ?)', 'error'));
  }, [open]);
  useEffect(() => loadPreview(value), [value]);

  const list = useMemo(() => {
    void version;
    const needle = q.trim().toLowerCase();
    return allFonts().filter((f) => (cat === 'all' || f.category === cat) && (!needle || f.family.toLowerCase().includes(needle)));
  }, [q, cat, version]);

  return (
    <div className="font-picker">
      <button className="select font-current" onClick={() => setOpen(!open)} style={{ fontFamily: `"${value}", system-ui` }}>
        <span>{value}</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <>
          <div className="menu-back" onClick={() => setOpen(false)} />
          <div className="font-pop">
            <div className="font-pop-head">
              <div className="search">
                <Search size={14} />
                <input autoFocus placeholder={`Rechercher parmi ${allFonts().length || '1 900'} polices…`} value={q} onChange={(e) => { setQ(e.target.value); setLimit(150); }} />
              </div>
              <button className="icon-btn" onClick={() => setOpen(false)}><X size={16} /></button>
            </div>
            <div className="chips scroll-x">
              {CATS.map((c) => (
                <button key={c} className={`chip ${cat === c ? 'active' : ''}`} onClick={() => { setCat(c); setLimit(150); }}>
                  {c === 'all' ? 'Toutes' : CATEGORY_FR[c]}
                </button>
              ))}
            </div>
            <div className="font-actions">
              <button
                className="btn ghost"
                onClick={async () => {
                  try {
                    const n = await loadLocalFonts();
                    setCat('local');
                    setVersion((v) => v + 1);
                    toast(`${n} polices trouvées sur ton ordinateur.`);
                  } catch (e) {
                    toast((e as Error).message, 'error');
                  }
                }}
              >
                Mes polices installées
              </button>
              <button
                className="btn ghost"
                onClick={async () => {
                  const added = await importFiles(await pickFiles('font'));
                  const f = added.find((a) => a.kind === 'font');
                  if (f) {
                    onChange(f.name);
                    setVersion((v) => v + 1);
                  }
                }}
              >
                <Upload size={14} /> Importer (.ttf, .otf)
              </button>
            </div>
            <div className="font-list">
              {list.slice(0, limit).map((f) => (
                <FontRow key={f.category + f.family} f={f} active={f.family === value} onPick={() => { onChange(f.family); setOpen(false); }} />
              ))}
              {list.length > limit && (
                <button className="btn ghost full" onClick={() => setLimit(limit + 300)}>
                  Afficher plus ({list.length - limit} restantes)
                </button>
              )}
              {!list.length && <p className="hint">Aucune police trouvée.</p>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
