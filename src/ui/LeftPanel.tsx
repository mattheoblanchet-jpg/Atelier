// Panneau de gauche : médias, audio (dont voix off), textes, effets, transitions.

import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Captions, LayoutTemplate, Clapperboard, Film, Image as ImageIcon, Layers, Mic, Music, Palette, Plus, Search, Smile, Sparkles, Square, Trash2, Type, Upload, X } from 'lucide-react';
import { SubtitlesDialog } from './SubtitlesDialog';
import { TEMPLATES } from '../state/templates';
import { SFX, renderSfx } from '../media/sfx';
import { MUSIC_STYLES, generateMusic } from '../media/music';
import { encodeWav } from '../export/exporter';
import { Slider, Toggle } from './controls';
import { createProxy, setProxiesEnabled, useProxies } from '../media/proxy';
import { runJob } from '../state/store';
import { useLayout } from '../state/layout';
import type { Asset, TransitionType } from '../types';
import { useEditor, type LeftTab } from '../state/store';
import { addAdjustmentClip, addAssetClip, addEffect, addTextClip, applyFilter, setTransition } from '../state/actions';
import { urlFor, useMedia } from '../media/registry';
import { importFiles, pickFiles, removeAsset } from '../persist/session';
import { fmtTime } from '../engine/timeline';
import { FILTERS, FILTER_CATEGORIES, STICKER_CATEGORIES, TEXT_CATEGORIES, TEXT_PRESETS, TRANSITIONS } from './presets';
import { EFFECTS, EFFECT_CATEGORIES } from '../engine/effects';
import { TAG_FR, loadTransitions, prettyName, type GLTransition } from '../engine/gltransitions';
import { loadFontCatalog, loadPreview } from '../media/fonts';
import { previews } from './previewRenderer';
import { defaultAnim } from '../state/defaults';

const TABS: { id: LeftTab; label: string; icon: React.ReactNode }[] = [
  { id: 'media', label: 'Médias', icon: <Film size={18} /> },
  { id: 'audio', label: 'Audio', icon: <AudioLines size={18} /> },
  { id: 'text', label: 'Texte', icon: <Type size={18} /> },
  { id: 'stickers', label: 'Stickers', icon: <Smile size={18} /> },
  { id: 'effects', label: 'Effets', icon: <Sparkles size={18} /> },
  { id: 'filters', label: 'Filtres', icon: <Palette size={18} /> },
  { id: 'transitions', label: 'Transitions', icon: <Clapperboard size={18} /> },
  { id: 'templates', label: 'Modèles', icon: <LayoutTemplate size={18} /> },
];

export function LeftPanel() {
  const tab = useEditor((s) => s.leftTab);
  const hidden = useLayout((s) => s.layout.hiddenTabs);
  return (
    <div className="left">
      <nav className="left-tabs">
        {TABS.filter((t) => !hidden.includes(t.id) || t.id === tab).map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => useEditor.setState({ leftTab: t.id })}>
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
      <div className="left-body" key={tab}>
        {tab === 'media' && <MediaTab />}
        {tab === 'audio' && <AudioTab />}
        {tab === 'text' && <TextTab />}
        {tab === 'stickers' && <StickersTab />}
        {tab === 'effects' && <EffectsTab />}
        {tab === 'filters' && <FiltersTab />}
        {tab === 'transitions' && <TransitionsTab />}
        {tab === 'templates' && <TemplatesTab />}
      </div>
    </div>
  );
}

function AssetCard({ a }: { a: Asset }) {
  const thumb = useMedia((s) => s.thumbs[a.id]);
  const hasProxy = useProxies((s) => !!s.ready[a.id]);
  const status = useMedia((s) => s.status[a.id]);
  const used = useEditor((s) => s.project.clips.some((c) => c.assetId === a.id));
  return (
    <div
      className={`asset ${status === 'missing' || status === 'needs-permission' ? 'missing' : ''}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-atelier-asset', a.id);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onDoubleClick={() => addAssetClip(a.id)}
      title={`${a.name}\nDouble-clic ou glisser vers la timeline`}
    >
      <div className="asset-thumb">
        {thumb ? <img src={thumb} alt="" draggable={false} /> : a.kind === 'audio' ? <AudioLines size={28} /> : a.kind === 'image' ? <ImageIcon size={28} /> : <Film size={28} />}
        {a.duration > 0 && <span className="asset-dur">{fmtTime(a.duration)}</span>}
        {used && <span className="asset-used" title="Utilisé dans la timeline" />}
        {hasProxy && <span className="asset-proxy" title="Proxy créé : aperçu fluide">P</span>}
        {a.kind === 'video' && !hasProxy && (
          <button className="asset-mkproxy" title="Créer un proxy (aperçu plus fluide pour les vidéos lourdes)" onClick={() => runJob(`Proxy de « ${a.name} »`, (pr) => createProxy(a.id, pr))}>
            P
          </button>
        )}
        {status === 'loading' && <span className="asset-status">…</span>}
        {status === 'unsupported' && <span className="asset-status warn" title="Format non lisible par ce navigateur">!</span>}
        {(status === 'missing' || status === 'needs-permission') && <span className="asset-status warn" title="Fichier introuvable">?</span>}
        <button className="asset-add" title="Ajouter à la timeline" onClick={() => addAssetClip(a.id)}>
          <Plus size={14} />
        </button>
        <button
          className="asset-del"
          title="Retirer du projet"
          onClick={() => {
            if (!used || confirm('Ce média est utilisé dans la timeline. Le retirer quand même ?')) removeAsset(a.id);
          }}
        >
          <Trash2 size={12} />
        </button>
      </div>
      <div className="asset-name">{a.name}</div>
    </div>
  );
}

function MediaTab() {
  const assets = useEditor((s) => s.project.assets);
  const [filter, setFilter] = useState<'all' | 'video' | 'image'>('all');
  const list = assets.filter((a) => (a.kind === 'video' || a.kind === 'image') && (filter === 'all' || a.kind === filter));
  return (
    <div className="tab-pane">
      <button className="btn primary full" onClick={async () => importFiles(await pickFiles('media'))}>
        <Upload size={16} /> Importer
      </button>
      <ProxyBar />
      <div className="seg-small">
        {(['all', 'video', 'image'] as const).map((f) => (
          <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
            {f === 'all' ? 'Tout' : f === 'video' ? 'Vidéos' : 'Photos'}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <div className="empty">
          <Film size={30} />
          <p>Glisse ici tes vidéos et photos (iPhone, caméra, GoPro…)</p>
          <p className="muted">Elles restent sur ton ordinateur : rien n'est envoyé sur internet.</p>
        </div>
      ) : (
        <div className="asset-grid">
          {list.map((a) => (
            <AssetCard key={a.id} a={a} />
          ))}
        </div>
      )}
    </div>
  );
}

function ProxyBar() {
  const enabled = useProxies((s) => s.enabled);
  const ready = useProxies((s) => s.ready);
  const assets = useEditor((s) => s.project.assets);
  const videos = assets.filter((a) => a.kind === 'video');
  const todo = videos.filter((a) => !ready[a.id]);
  if (!videos.length) return null;
  return (
    <div className="proxy-bar">
      <Toggle checked={enabled} onChange={setProxiesEnabled} label="Aperçu fluide (proxys)" />
      {todo.length > 0 && (
        <button className="btn ghost" onClick={() => runJob('Création des proxys', async (pr) => {
          for (let i = 0; i < todo.length; i++) await createProxy(todo[i].id, (f) => pr((i + f) / todo.length));
        })}>
          Créer ({todo.length})
        </button>
      )}
    </div>
  );
}

function AudioTab() {
  const all = useEditor((s) => s.project.assets);
  const assets = all.filter((a) => a.kind === 'audio');
  return (
    <div className="tab-pane">
      <button className="btn primary full" onClick={async () => importFiles(await pickFiles('audio'))}>
        <Upload size={16} /> Importer de la musique / des sons
      </button>
      <VoiceRecorder />
      <MusicGenerator />
      <SfxLibrary />
      <h4 className="pane-title">Mes sons</h4>
      {assets.length === 0 ? (
        <div className="empty">
          <AudioLines size={30} />
          <p>Importe tes musiques (MP3, WAV, M4A…) ou enregistre une voix off.</p>
          <p className="muted">Sources gratuites : YouTube Audio Library, Pixabay Music, Uppbeat, Free Music Archive.</p>
        </div>
      ) : (
        <div className="audio-list">
          {assets.map((a) => (
            <AudioRow key={a.id} a={a} />
          ))}
        </div>
      )}
    </div>
  );
}

function AudioRow({ a }: { a: Asset }) {
  const [playing, setPlaying] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  const toggle = () => {
    if (!audio.current) {
      const u = urlFor(a.id);
      if (!u) return;
      audio.current = new Audio(u);
      audio.current.onended = () => setPlaying(false);
    }
    if (playing) audio.current.pause();
    else audio.current.play();
    setPlaying(!playing);
  };
  return (
    <div
      className="audio-row"
      draggable
      onDragStart={(e) => e.dataTransfer.setData('application/x-atelier-asset', a.id)}
      onDoubleClick={() => addAssetClip(a.id)}
    >
      <button className="icon-btn" onClick={toggle} title="Écouter">
        {playing ? <Square size={14} /> : <span className="play-tri">▶</span>}
      </button>
      <div className="audio-meta">
        <span className="audio-name">{a.name}</span>
        <span className="muted">{fmtTime(a.duration)}</span>
      </div>
      <button className="icon-btn" title="Ajouter au curseur" onClick={() => addAssetClip(a.id)}>
        <Plus size={15} />
      </button>
      <button className="icon-btn danger" title="Retirer" onClick={() => removeAsset(a.id)}>
        <Trash2 size={13} />
      </button>
    </div>
  );
}

// ---------- Bruitages et musique générée ----------

async function importBuffer(buf: AudioBuffer, name: string, at?: number) {
  const file = new File([encodeWav(buf)], `${name}.wav`, { type: 'audio/wav' });
  const [asset] = await importFiles([{ file }]);
  if (asset) addAssetClip(asset.id, { start: at ?? useEditor.getState().time });
  return asset;
}

function SfxLibrary() {
  const [busy, setBusy] = useState<string | null>(null);
  const preview = async (id: string) => {
    const def = SFX.find((x) => x.id === id)!;
    const buf = await renderSfx(def);
    const ctx = new AudioContext();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start();
    src.onended = () => ctx.close();
  };
  const cats = [...new Set(SFX.map((x) => x.cat))];
  return (
    <div>
      <h4 className="pane-title">Bruitages ({SFX.length})</h4>
      {cats.map((cat) => (
        <div key={cat} className="sfx-cat">
          <span className="sfx-cat-name">{cat}</span>
          <div className="sfx-grid">
            {SFX.filter((x) => x.cat === cat).map((x) => (
              <div key={x.id} className="sfx">
                <button className="icon-btn tiny" title="Écouter" onClick={() => preview(x.id)}><span className="play-tri">▶</span></button>
                <span>{x.name}</span>
                <button className="icon-btn tiny" title="Ajouter au curseur" disabled={busy === x.id} onClick={async () => {
                  setBusy(x.id);
                  await importBuffer(await renderSfx(x), x.name);
                  setBusy(null);
                }}><Plus size={13} /></button>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function MusicGenerator() {
  const [style, setStyle] = useState(MUSIC_STYLES[0].id);
  const [dur, setDur] = useState(60);
  const [busy, setBusy] = useState(false);
  const st = MUSIC_STYLES.find((m) => m.id === style)!;
  return (
    <div className="music-gen">
      <h4 className="pane-title"><Music size={14} /> Générer une musique libre de droits</h4>
      <select className="select full-w" value={style} onChange={(e) => setStyle(e.target.value)}>
        {MUSIC_STYLES.map((m) => <option key={m.id} value={m.id}>{m.name} · {m.bpm} BPM</option>)}
      </select>
      <p className="hint">{st.mood}</p>
      <Slider label="Durée" value={dur} min={10} max={300} step={5} format={(v) => fmtTime(v)} onChange={(v) => setDur(v)} />
      <button className="btn ghost full" disabled={busy} onClick={async () => {
        setBusy(true);
        try {
          const buf = await generateMusic(style, dur, Math.floor(Math.random() * 1e9), Math.floor(Math.random() * 7));
          await importBuffer(buf, `Musique ${st.name} ${st.bpm} BPM`, 0);
        } finally {
          setBusy(false);
        }
      }}>
        {busy ? 'Composition en cours…' : 'Composer et ajouter (chaque clic = nouveau morceau)'}
      </button>
    </div>
  );
}

function VoiceRecorder() {
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [secs, setSecs] = useState(0);
  const timer = useRef(0);
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      const at = useEditor.getState().time;
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        clearInterval(timer.current);
        const type = r.mimeType || 'audio/webm';
        const ext = type.includes('mp4') ? 'm4a' : 'webm';
        const file = new File(chunks, `Voix off ${new Date().toLocaleTimeString('fr-FR')}.${ext}`, { type });
        const [asset] = await importFiles([{ file }]);
        if (asset) addAssetClip(asset.id, { start: at });
      };
      r.start(250);
      setRec(r);
      setSecs(0);
      timer.current = window.setInterval(() => setSecs((s) => s + 1), 1000);
    } catch {
      alert("Impossible d'accéder au micro. Vérifie l'autorisation dans ton navigateur.");
    }
  };
  const stop = () => {
    rec?.stop();
    setRec(null);
  };
  return rec ? (
    <button className="btn danger full" onClick={stop}>
      <span className="rec-dot" /> Arrêter l'enregistrement · {fmtTime(secs)}
    </button>
  ) : (
    <button className="btn ghost full" onClick={start} title="La voix off sera placée au curseur">
      <Mic size={16} /> Enregistrer une voix off
    </button>
  );
}

// ---------- Composants communs ----------

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="search">
      <Search size={14} />
      <input value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {value && (
        <button className="icon-btn tiny" onClick={() => onChange('')}>
          <X size={12} />
        </button>
      )}
    </div>
  );
}

function CatChips({ cats, value, onChange }: { cats: string[]; value: string; onChange: (c: string) => void }) {
  return (
    <div className="chips">
      {['Tout', ...cats].map((c) => (
        <button key={c} className={`chip ${value === c ? 'active' : ''}`} onClick={() => onChange(c)}>
          {c}
        </button>
      ))}
    </div>
  );
}

/** Carte avec vignette fixe et aperçu animé au survol (transitions GL et effets). */
function PreviewCard(props: { kind: 'gl' | 'fx'; name: string; label: string; at: number; active?: boolean; onClick: () => void; disabled?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [thumb, setThumb] = useState<string | null>(null);
  const [hover, setHover] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        previews().thumb(props.kind, props.name, props.at).then(setThumb).catch(() => undefined);
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, [props.kind, props.name, props.at]);
  useEffect(() => {
    if (!hover) return;
    let raf = 0;
    let alive = true;
    const t0 = performance.now();
    const loop = async () => {
      if (!alive) return;
      const el = (performance.now() - t0) / 1000;
      const src = props.kind === 'gl' ? await previews().drawTransition(props.name, (el % 1.6) / 1.6) : await previews().drawEffect(props.name, el);
      const c = canvas.current;
      if (src && c && alive) c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [hover, props.kind, props.name]);
  return (
    <button
      ref={ref}
      className={`pcard ${props.active ? 'active' : ''}`}
      disabled={props.disabled}
      onClick={props.onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      title={props.label}
    >
      <span className="pcard-img">
        {thumb && <img src={thumb} alt="" />}
        {hover && <canvas ref={canvas} width={192} height={108} />}
      </span>
      <span className="pcard-name">{props.label}</span>
    </button>
  );
}

// ---------- Texte ----------

function TextTab() {
  const [cat, setCat] = useState('Tout');
  const [q, setQ] = useState('');
  const [subs, setSubs] = useState(false);
  useEffect(() => {
    loadFontCatalog().then(() => TEXT_PRESETS.forEach((p) => p.style.fontFamily && loadPreview(p.style.fontFamily))).catch(() => undefined);
  }, []);
  const list = TEXT_PRESETS.filter((p) => (cat === 'Tout' || p.cat === cat) && (!q || p.name.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="tab-pane">
      <button className="btn primary full" onClick={() => addTextClip()}>
        <Type size={16} /> Ajouter un texte
      </button>
      <button className="btn ai full" onClick={() => setSubs(true)}>
        <Captions size={16} /> Sous-titres automatiques
      </button>
      {subs && <SubtitlesDialog onClose={() => setSubs(false)} />}
      <SearchBox value={q} onChange={setQ} placeholder="Rechercher un style…" />
      <CatChips cats={TEXT_CATEGORIES} value={cat} onChange={setCat} />
      <div className="text-grid">
        {list.map((p) => (
          <button
            key={p.id}
            className="text-preset"
            onClick={() =>
              addTextClip(p.style, {
                anim: { ...defaultAnim(), inType: p.anim?.inType ?? 'none', outType: p.anim?.outType ?? 'none', inDuration: p.anim?.inDuration ?? 0.5, outDuration: p.anim?.outDuration ?? 0.4, loopType: p.anim?.loopType ?? 'none' },
                transform: { x: 0, y: p.y ?? 0, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false },
              })
            }
          >
            <span
              className="text-sample"
              style={{
                fontFamily: `"${p.style.fontFamily}", system-ui`,
                fontWeight: p.style.bold === false ? 400 : 700,
                fontStyle: p.style.italic ? 'italic' : 'normal',
                color: p.style.color ?? '#fff',
                background: p.style.bgOpacity ? p.style.bgColor : 'transparent',
                WebkitTextStroke: p.style.strokeWidth ? `1px ${p.style.strokeColor}` : undefined,
                textShadow: p.style.shadowColor && (p.style.shadow ?? 0) > 0.8 ? `0 0 8px ${p.style.shadowColor}` : undefined,
                letterSpacing: p.style.letterSpacing ? `${Math.min(4, p.style.letterSpacing / 3)}px` : undefined,
              }}
            >
              {p.style.content?.split('\n')[0].slice(0, 16)}
            </span>
            <span className="preset-name">{p.name}</span>
          </button>
        ))}
      </div>
      <p className="hint">Le texte est ajouté au curseur, au-dessus de ta vidéo. Toutes les polices Google (plus de 1 900) sont dans le panneau de droite.</p>
    </div>
  );
}

// ---------- Stickers ----------

function StickersTab() {
  const add = (emoji: string) =>
    addTextClip(
      { content: emoji, fontFamily: 'Noto Color Emoji', fontSize: 220, shadow: 0, bold: false },
      { anim: { ...defaultAnim(), inType: 'pop', outType: 'zoom-out', loopType: 'float', loopSpeed: 0.6 }, name: `Sticker ${emoji}` },
    );
  return (
    <div className="tab-pane">
      <p className="hint">Clique sur un sticker pour l'ajouter au curseur. Il arrive avec une animation que tu peux changer à droite.</p>
      {STICKER_CATEGORIES.map((c) => (
        <div key={c.name}>
          <h4 className="pane-title">{c.name}</h4>
          <div className="sticker-grid">
            {c.items.map((e) => (
              <button key={e} className="sticker" onClick={() => add(e)}>
                {e}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------- Effets vidéo ----------

function EffectsTab() {
  const selection = useEditor((s) => s.selection);
  const [cat, setCat] = useState('Tout');
  const [q, setQ] = useState('');
  const list = EFFECTS.filter((e) => (cat === 'Tout' || e.cat === cat) && (!q || e.name.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="tab-pane">
      <p className="hint">
        {selection.length ? "Clique sur un effet pour l'ajouter au clip sélectionné." : "Aucun clip sélectionné : l'effet sera posé sur un calque d'ajustement (il s'applique à tout ce qui est dessous)."}
        {' '}Survole pour l'aperçu.
      </p>
      <SearchBox value={q} onChange={setQ} placeholder={`Rechercher parmi ${EFFECTS.length} effets…`} />
      <CatChips cats={EFFECT_CATEGORIES} value={cat} onChange={setCat} />
      <div className="pcard-grid">
        {list.map((e) => (
          <PreviewCard key={e.id} kind="fx" name={e.id} label={e.name} at={0.6} onClick={() => addEffect(selection, e.id)} />
        ))}
      </div>
      <button className="btn ghost full" onClick={addAdjustmentClip}>
        <Layers size={16} /> Calque d'ajustement vide
      </button>
    </div>
  );
}

// ---------- Filtres ----------

function FiltersTab() {
  const selection = useEditor((s) => s.selection);
  const [cat, setCat] = useState('Tout');
  const [q, setQ] = useState('');
  const list = FILTERS.filter((f) => (cat === 'Tout' || f.cat === cat) && (!q || f.name.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="tab-pane">
      {!selection.length && <p className="hint">Sélectionne un clip dans la timeline, puis choisis un filtre.</p>}
      <SearchBox value={q} onChange={setQ} placeholder={`Rechercher parmi ${FILTERS.length} filtres…`} />
      <CatChips cats={FILTER_CATEGORIES} value={cat} onChange={setCat} />
      <div className="filter-grid big">
        {list.map((f) => (
          <button key={f.id} className="filter" disabled={!selection.length} onClick={() => applyFilter(selection, f)}>
            <span className="filter-swatch" style={{ background: f.swatch }} />
            <span>{f.name}</span>
          </button>
        ))}
      </div>
      <p className="hint">Réglages fins (lumière, couleur, LUT…) dans le panneau de droite, onglet Couleur.</p>
    </div>
  );
}

// ---------- Transitions ----------

function TransitionsTab() {
  const selection = useEditor((s) => s.selection);
  const current = useEditor((s) => s.project.clips.find((c) => s.selection.includes(c.id))?.transition?.type);
  const [list, setList] = useState<GLTransition[]>([]);
  const [tag, setTag] = useState('Tout');
  const [q, setQ] = useState('');
  const [error, setError] = useState(false);
  useEffect(() => {
    loadTransitions().then(setList).catch(() => setError(true));
  }, []);
  const tags = useMemo(() => {
    const count = new Map<string, number>();
    for (const t of list) for (const g of t.t) count.set(g, (count.get(g) ?? 0) + 1);
    return [...count.entries()].filter(([g]) => TAG_FR[g]).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([g]) => TAG_FR[g]);
  }, [list]);
  const needle = q.trim().toLowerCase();
  const filtered = list.filter(
    (t) =>
      (tag === 'Tout' || t.t.some((g) => TAG_FR[g] === tag)) &&
      (!needle || t.n.toLowerCase().includes(needle) || prettyName(t.n).toLowerCase().includes(needle) || t.t.some((g) => (TAG_FR[g] ?? g).toLowerCase().includes(needle))),
  );
  const apply = (type: TransitionType) => setTransition(selection, type, type.startsWith('gl:') ? 0.8 : 0.6);
  return (
    <div className="tab-pane">
      <p className="hint">Sélectionne le clip qui <strong>arrive</strong> (le 2e de deux clips collés), puis choisis une transition. Survole une vignette pour la voir en mouvement.</p>
      <h4 className="pane-title">Classiques</h4>
      <div className="trans-grid">
        {TRANSITIONS.map((t) => (
          <button key={t.id} className={`trans ${current === t.id ? 'active' : ''}`} disabled={!selection.length} onClick={() => apply(t.id)}>
            <span className="trans-icon">{t.icon}</span>
            <span>{t.name}</span>
          </button>
        ))}
      </div>
      <h4 className="pane-title">Bibliothèque ({list.length || '…'})</h4>
      {error && <p className="hint">Impossible de charger la bibliothèque de transitions.</p>}
      <SearchBox value={q} onChange={setQ} placeholder="Rechercher (zoom, glitch, cube, papier…)" />
      <CatChips cats={tags} value={tag} onChange={setTag} />
      <div className="pcard-grid">
        {filtered.slice(0, 240).map((t) => (
          <PreviewCard
            key={t.n}
            kind="gl"
            name={t.n}
            label={prettyName(t.n)}
            at={t.p}
            active={current === `gl:${t.n}`}
            disabled={!selection.length}
            onClick={() => apply(`gl:${t.n}`)}
          />
        ))}
      </div>
      {filtered.length > 240 && <p className="hint">{filtered.length - 240} autres : affine ta recherche ou choisis une catégorie.</p>}
      <p className="hint">Transitions de la collection libre gl-transitions (licence MIT).</p>
    </div>
  );
}

// ---------- Modèles ----------

function TemplatesTab() {
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <div className="tab-pane">
      <p className="hint">Un clic applique un montage complet sur ta timeline. Tout s'annule d'un seul Ctrl/Cmd+Z.</p>
      {TEMPLATES.map((t) => (
        <button key={t.id} className="template" disabled={!!busy} onClick={async () => { setBusy(t.id); try { await t.run(); } finally { setBusy(null); } }}>
          <span className="template-emoji">{t.emoji}</span>
          <span className="template-meta">
            <strong>{t.name}{busy === t.id ? ' — en cours…' : ''}</strong>
            <span>{t.description}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
