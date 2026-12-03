// Onglet « Bruitages » : la grande bibliothèque de sons générés, tes créations, et la recherche en ligne (Freesound).

import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Dices, Globe, Loader2, Pencil, Plus, Square, Star, Trash2, Wand2, X, Search } from 'lucide-react';
import { SFX, SFX_CATEGORIES, renderSfx, searchSfx, type SfxDef } from '../media/sfx';
import { decodeBlob, playBuffer, stopPreview, fmtDur } from '../media/audioUtil';
import { encodeWav } from '../export/exporter';
import { addMySound, addSoundBlob, deleteMySound, getMySound, refreshMySounds, renameMySound, useMySounds, type MySoundInfo } from '../persist/sounds';
import { toast, update, useEditor } from '../state/store';
import { storedHere } from '../platform';

const FAV_KEY = 'atelier.sfxFavs';
function readFavs(): string[] {
  try {
    return JSON.parse(localStorage.getItem(FAV_KEY) ?? '[]');
  } catch {
    return [];
  }
}

export async function addSfxToTimeline(def: SfxDef, seed = 0, at?: number, trackId?: string) {
  const buf = await renderSfx(def, seed);
  return addSoundBlob(encodeWav(buf), seed ? `${def.name} (variante ${seed})` : def.name, at, trackId);
}

/** Lecture d'aperçu partagée : un seul son à la fois. */
let playingKey: string | null = null;
const listeners = new Set<() => void>();
function setPlaying(k: string | null) {
  playingKey = k;
  listeners.forEach((l) => l());
}
function usePlayingKey() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((x) => x + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return playingKey;
}
async function previewBuffer(key: string, get: () => Promise<AudioBuffer>) {
  if (playingKey === key) {
    stopPreview();
    setPlaying(null);
    return;
  }
  stopPreview();
  setPlaying(key);
  try {
    const buf = await get();
    if (playingKey !== key) return;
    playBuffer(buf, { onEnd: () => playingKey === key && setPlaying(null) });
  } catch {
    setPlaying(null);
    toast("Lecture impossible.", 'error');
  }
}

type View = 'all' | 'favs' | 'mine' | 'online' | string;

export function SoundsTab() {
  const [q, setQ] = useState('');
  const [view, setView] = useState<View>('all');
  const [favs, setFavs] = useState<string[]>(readFavs);
  const [seeds, setSeeds] = useState<Record<string, number>>({});
  const mineCount = useMySounds((s) => s.list.length);

  useEffect(() => {
    refreshMySounds();
  }, []);

  const toggleFav = (id: string) => {
    const next = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id];
    setFavs(next);
    try {
      localStorage.setItem(FAV_KEY, JSON.stringify(next));
    } catch {
      /* stockage indisponible */
    }
  };

  const list = useMemo(() => {
    let l = q.trim() ? searchSfx(q) : SFX;
    if (view === 'favs') l = l.filter((s) => favs.includes(s.id));
    else if (view !== 'all' && view !== 'mine' && view !== 'online') l = l.filter((s) => s.cat === view);
    return l;
  }, [q, view, favs]);

  const showSfx = view !== 'mine' && view !== 'online';
  const grouped = showSfx && !q.trim() && view === 'all';

  return (
    <div className="tab-pane sounds-tab">
      <button className="btn primary full" onClick={() => useEditor.setState({ studio: { tab: 'synth' } })}>
        <Wand2 size={16} /> Créer mon propre son (studio)
      </button>
      <div className="search">
        <Search size={14} />
        <input value={q} placeholder={`Chercher parmi ${SFX.length} bruitages (porte, rire, pluie…)`} onChange={(e) => setQ(e.target.value)} />
        {q && (
          <button className="icon-btn tiny" onClick={() => setQ('')}>
            <X size={12} />
          </button>
        )}
      </div>
      <div className="chips-scroll">
        <button className={`chip ${view === 'all' ? 'active' : ''}`} onClick={() => setView('all')}>Tous</button>
        <button className={`chip ${view === 'favs' ? 'active' : ''}`} onClick={() => setView('favs')}><Star size={11} /> Favoris {favs.length ? `(${favs.length})` : ''}</button>
        <button className={`chip ${view === 'mine' ? 'active' : ''}`} onClick={() => setView('mine')}>Mes sons {mineCount ? `(${mineCount})` : ''}</button>
        <button className={`chip ${view === 'online' ? 'active' : ''}`} onClick={() => setView('online')}><Globe size={11} /> En ligne</button>
        {SFX_CATEGORIES.map((c) => (
          <button key={c.id} className={`chip ${view === c.id ? 'active' : ''}`} onClick={() => setView(c.id)}>
            {c.icon} {c.id}
          </button>
        ))}
      </div>
      {view === 'mine' && <MySoundsList />}
      {view === 'online' && <FreesoundPanel initialQuery={q} />}
      {showSfx && (
        <div className="sfx-list">
          {list.length === 0 && (
            <div className="empty">
              <p>{view === 'favs' ? 'Touche l’étoile d’un bruitage pour le retrouver ici.' : 'Aucun bruitage trouvé.'}</p>
              {q && <button className="btn ghost" onClick={() => setView('online')}><Globe size={14} /> Chercher « {q} » en ligne (Freesound)</button>}
            </div>
          )}
          {list.map((s, i) => (
            <div key={s.id}>
              {grouped && (i === 0 || list[i - 1].cat !== s.cat) && (
                <div className="sfx-cat-name">{SFX_CATEGORIES.find((c) => c.id === s.cat)?.icon} {s.cat}</div>
              )}
              <SfxRow
                def={s}
                seed={seeds[s.id] ?? 0}
                fav={favs.includes(s.id)}
                onFav={() => toggleFav(s.id)}
                onSeed={(n) => {
                  setSeeds({ ...seeds, [s.id]: n });
                  previewBuffer(`${s.id}:${n}`, () => renderSfx(s, n));
                }}
              />
            </div>
          ))}
        </div>
      )}
      <p className="hint">Tous ces sons sont fabriqués par Atelier (synthèse) : libres de droits, sans risque sur YouTube. Le dé crée une variante.</p>
    </div>
  );
}

function SfxRow({ def, seed, fav, onFav, onSeed }: { def: SfxDef; seed: number; fav: boolean; onFav: () => void; onSeed: (n: number) => void }) {
  const playing = usePlayingKey() === `${def.id}:${seed}`;
  const [busy, setBusy] = useState(false);
  return (
    <div
      className="sfx-row"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-atelier-sfx', `${def.id}:${seed}`);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onDoubleClick={() => addSfxToTimeline(def, seed)}
      title={`${def.name} — double-clic ou glisser vers la timeline`}
    >
      <button className={`icon-btn ${playing ? 'active' : ''}`} title="Écouter" onClick={() => previewBuffer(`${def.id}:${seed}`, () => renderSfx(def, seed))}>
        {playing ? <Square size={13} /> : <span className="play-tri">▶</span>}
      </button>
      <div className="sfx-meta">
        <span className="sfx-name">{def.name}{seed ? <em className="badge">v{seed + 1}</em> : null}</span>
        <span className="muted">{fmtDur(def.duration)}</span>
      </div>
      <span className="sfx-more">
        <button className="icon-btn" title="Variante (une autre version du même son)" onClick={() => onSeed(seed + 1)}>
          <Dices size={14} />
        </button>
        <button className="icon-btn" title="Retoucher dans le studio" onClick={() => useEditor.setState({ studio: { tab: 'edit', source: { kind: 'sfx', id: def.id, seed } } })}>
          <Pencil size={13} />
        </button>
      </span>
      <button className={`icon-btn ${fav ? 'fav' : 'unfav'}`} title={fav ? 'Retirer des favoris' : 'Ajouter aux favoris'} onClick={onFav}>
        <Star size={14} fill={fav ? 'currentColor' : 'none'} />
      </button>
      <button
        className="icon-btn"
        title="Ajouter au curseur"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await addSfxToTimeline(def, seed);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 size={14} className="spin" /> : <Plus size={15} />}
      </button>
    </div>
  );
}

// ---------- Mes sons ----------

const decoded = new Map<string, Promise<AudioBuffer>>();
const decodeMine = (id: string) => {
  let p = decoded.get(id);
  if (!p) {
    p = getMySound(id).then((s) => {
      if (!s) throw new Error('introuvable');
      return decodeBlob(s.blob);
    });
    decoded.set(id, p);
  }
  return p;
};

const KIND_LABEL: Record<string, string> = { synth: 'Synthé', recording: 'Enregistrement', beat: 'Rythme', online: 'En ligne', edit: 'Retouché' };

function MySoundsList() {
  const list = useMySounds((s) => s.list);
  const loaded = useMySounds((s) => s.loaded);
  if (!loaded) return <p className="hint">Chargement…</p>;
  if (!list.length)
    return (
      <div className="empty">
        <p>Tes créations apparaîtront ici, dans tous tes projets.</p>
        <p className="muted">Ouvre le studio pour fabriquer un bruitage, enregistrer ta voix et la transformer, ou composer un rythme.</p>
        <button className="btn ghost" onClick={() => useEditor.setState({ studio: { tab: 'synth' } })}><Wand2 size={14} /> Ouvrir le studio</button>
      </div>
    );
  return (
    <div className="sfx-list">
      {list.map((s) => (
        <MySoundRow key={s.id} s={s} />
      ))}
    </div>
  );
}

function MySoundRow({ s }: { s: MySoundInfo }) {
  const playing = usePlayingKey() === 'mine:' + s.id;
  return (
    <div
      className="sfx-row"
      draggable
      onDragStart={(e) => e.dataTransfer.setData('application/x-atelier-mysound', s.id)}
      onDoubleClick={() => addMySound(s.id)}
      title={s.credit ? `Crédit : ${s.credit}` : s.name}
    >
      <button className={`icon-btn ${playing ? 'active' : ''}`} title="Écouter" onClick={() => previewBuffer('mine:' + s.id, () => decodeMine(s.id))}>
        {playing ? <Square size={13} /> : <span className="play-tri">▶</span>}
      </button>
      <div className="sfx-meta">
        <span className="sfx-name">{s.name}</span>
        <span className="muted">{KIND_LABEL[s.kind] ?? ''} · {fmtDur(s.duration)}</span>
      </div>
      <button className="icon-btn" title="Renommer" onClick={() => {
        const n = prompt('Nouveau nom', s.name);
        if (n?.trim()) renameMySound(s.id, n.trim());
      }}>
        <Pencil size={13} />
      </button>
      <button className="icon-btn" title="Retoucher dans le studio" onClick={() => useEditor.setState({ studio: { tab: 'edit', source: { kind: 'mine', id: s.id } } })}>
        <Wand2 size={13} />
      </button>
      <button className="icon-btn danger" title="Supprimer de Mes sons" onClick={() => confirm(`Supprimer « ${s.name} » de Mes sons ?`) && deleteMySound(s.id)}>
        <Trash2 size={13} />
      </button>
      <button className="icon-btn" title="Ajouter au curseur" onClick={() => addMySound(s.id)}>
        <Plus size={15} />
      </button>
    </div>
  );
}

// ---------- Freesound (sons enregistrés, sous licence Creative Commons) ----------

interface FsResult {
  id: number;
  name: string;
  duration: number;
  license: string;
  username: string;
  url?: string;
  previews: Record<string, string>;
}

const FS_KEY = 'atelier.freesoundKey';
const licenseShort = (l: string) =>
  /zero|publicdomain|\/0\//i.test(l) ? 'CC0' : /by-nc/i.test(l) ? 'CC BY-NC' : /sampling/i.test(l) ? 'Sampling+' : /by\//i.test(l) || /attribution/i.test(l) ? 'CC BY' : 'CC';

function FreesoundPanel({ initialQuery }: { initialQuery: string }) {
  const [key, setKey] = useState(() => {
    try {
      return localStorage.getItem(FS_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState(initialQuery);
  const [cc0, setCc0] = useState(false);
  const [res, setRes] = useState<FsResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlayingId] = useState<number | null>(null);
  const credits = useEditor((s) => s.project.credits ?? []);
  useEffect(() => () => audio.current?.pause(), []);

  const search = async () => {
    if (!q.trim()) return;
    setBusy(true);
    setErr('');
    try {
      const filter = `duration:[0 TO 90]${cc0 ? ' license:"Creative Commons 0"' : ''}`;
      const params = new URLSearchParams({ query: q.trim(), fields: 'id,name,duration,license,username,previews,url', page_size: '40', filter, token: key });
      const r = await fetch(`https://freesound.org/apiv2/search/text/?${params}`);
      if (r.status === 401) throw new Error('Clé refusée par Freesound : vérifie-la.');
      if (!r.ok) throw new Error(`Freesound a répondu ${r.status}.`);
      const data = await r.json();
      setRes(data.results ?? []);
    } catch (e) {
      setErr(e instanceof TypeError ? 'Connexion à Freesound impossible (réseau ou blocage du navigateur).' : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const play = (s: FsResult) => {
    audio.current?.pause();
    if (playing === s.id) {
      setPlayingId(null);
      return;
    }
    const a = new Audio(s.previews['preview-hq-mp3'] ?? s.previews['preview-lq-mp3']);
    a.onended = () => setPlayingId(null);
    a.play().catch(() => setPlayingId(null));
    audio.current = a;
    setPlayingId(s.id);
  };

  const add = async (s: FsResult) => {
    try {
      const r = await fetch(s.previews['preview-hq-mp3'] ?? s.previews['preview-lq-mp3']);
      if (!r.ok) throw new Error();
      const blob = await r.blob();
      const lic = licenseShort(s.license);
      await addSoundBlob(blob, s.name.replace(/\.(wav|mp3|ogg|flac|aiff?)$/i, ''));
      const credit = `« ${s.name} » par ${s.username} (freesound.org, ${lic})`;
      if (lic !== 'CC0') {
        update((p) => {
          p.credits = [...new Set([...(p.credits ?? []), credit])];
        });
        toast('Son ajouté. Pense à citer l’auteur : crédits copiables en bas de la liste.');
      }
    } catch {
      toast("Téléchargement impossible depuis Freesound. Ouvre la page du son pour le télécharger, puis importe-le.", 'error');
      if (s.url) window.open(s.url, '_blank', 'noopener');
    }
  };

  if (!key)
    return (
      <div className="fs-setup">
        <p><strong>Des centaines de milliers de vrais sons enregistrés</strong> (rires, animaux, voix, objets…) grâce à <a href="https://freesound.org" target="_blank" rel="noreferrer">Freesound</a>, une bibliothèque libre et gratuite.</p>
        <ol>
          <li>Crée un compte gratuit sur <a href="https://freesound.org" target="_blank" rel="noreferrer">freesound.org</a>.</li>
          <li>Va sur <a href="https://freesound.org/apiv2/apply" target="_blank" rel="noreferrer">freesound.org/apiv2/apply</a> et demande une clé (« API key »).</li>
          <li>Colle la clé ici : elle reste {storedHere}.</li>
        </ol>
        <div className="row-inline">
          <input className="input" placeholder="Clé Freesound" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button className="btn primary" disabled={!draft.trim()} onClick={() => {
            try {
              localStorage.setItem(FS_KEY, draft.trim());
            } catch {
              /* stockage indisponible */
            }
            setKey(draft.trim());
          }}>OK</button>
        </div>
      </div>
    );

  return (
    <div className="fs-panel">
      <div className="row-inline">
        <input className="input" placeholder="Ex. : rire enfant, chien, foule stade…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} />
        <button className="btn primary" disabled={busy} onClick={search}>{busy ? <Loader2 size={14} className="spin" /> : <Search size={14} />}</button>
      </div>
      <label className="check"><input type="checkbox" checked={cc0} onChange={(e) => setCc0(e.target.checked)} /> Seulement les sons sans obligation de citer l’auteur (CC0)</label>
      <p className="hint">Astuce : les recherches en anglais donnent plus de résultats (laugh, dog bark, crowd…).</p>
      {err && <p className="error-text">{err}</p>}
      {res && res.length === 0 && <p className="hint">Aucun résultat.</p>}
      <div className="sfx-list">
        {res?.map((s) => (
          <div key={s.id} className="sfx-row">
            <button className={`icon-btn ${playing === s.id ? 'active' : ''}`} title="Écouter" onClick={() => play(s)}>
              {playing === s.id ? <Square size={13} /> : <span className="play-tri">▶</span>}
            </button>
            <div className="sfx-meta">
              <span className="sfx-name">{s.name}</span>
              <span className="muted">{fmtDur(s.duration)} · {licenseShort(s.license)} · {s.username}</span>
            </div>
            <button className="icon-btn" title="Ajouter au curseur" onClick={() => add(s)}><Plus size={15} /></button>
          </div>
        ))}
      </div>
      {credits.length > 0 && (
        <div className="fs-credits">
          <h4 className="pane-title">Crédits de ce projet</h4>
          <p className="hint">À coller dans la description de ta vidéo :</p>
          <textarea readOnly value={'Sons : ' + credits.join(' ; ')} rows={3} />
          <button className="btn ghost" onClick={() => navigator.clipboard?.writeText('Sons : ' + credits.join(' ; ')).then(() => toast('Crédits copiés.'))}><Copy size={13} /> Copier</button>
        </div>
      )}
      <button className="btn ghost small" onClick={() => {
        try {
          localStorage.removeItem(FS_KEY);
        } catch {
          /* stockage indisponible */
        }
        setKey('');
      }}>Changer de clé</button>
      <p className="hint">Licences : CC0 = libre ; CC BY = citer l’auteur ; CC BY-NC = citer et pas d’usage commercial.</p>
    </div>
  );
}

