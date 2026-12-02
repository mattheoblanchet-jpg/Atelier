// Panneau de gauche : médias, audio (dont voix off), textes, effets, transitions.

import { useEffect, useRef, useState } from 'react';
import { AudioLines, Clapperboard, Film, Image as ImageIcon, Layers, Mic, Plus, Sparkles, Square, Trash2, Type, Upload, Wand2 } from 'lucide-react';
import type { Asset } from '../types';
import { useEditor, type LeftTab } from '../state/store';
import { addAdjustmentClip, addAssetClip, addTextClip, applyFilter, setTransition } from '../state/actions';
import { urlFor, useMedia } from '../media/registry';
import { importFiles, pickFiles, removeAsset } from '../persist/session';
import { fmtTime } from '../engine/timeline';
import { FILTERS, TEXT_PRESETS, TRANSITIONS } from './presets';

const TABS: { id: LeftTab; label: string; icon: React.ReactNode }[] = [
  { id: 'media', label: 'Médias', icon: <Film size={18} /> },
  { id: 'audio', label: 'Audio', icon: <AudioLines size={18} /> },
  { id: 'text', label: 'Texte', icon: <Type size={18} /> },
  { id: 'effects', label: 'Effets', icon: <Sparkles size={18} /> },
  { id: 'transitions', label: 'Transitions', icon: <Clapperboard size={18} /> },
];

export function LeftPanel() {
  const tab = useEditor((s) => s.leftTab);
  return (
    <div className="left">
      <nav className="left-tabs">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => useEditor.setState({ leftTab: t.id })}>
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
      <div className="left-body">
        {tab === 'media' && <MediaTab />}
        {tab === 'audio' && <AudioTab />}
        {tab === 'text' && <TextTab />}
        {tab === 'effects' && <EffectsTab />}
        {tab === 'transitions' && <TransitionsTab />}
      </div>
    </div>
  );
}

function AssetCard({ a }: { a: Asset }) {
  const thumb = useMedia((s) => s.thumbs[a.id]);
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

function AudioTab() {
  const all = useEditor((s) => s.project.assets);
  const assets = all.filter((a) => a.kind === 'audio');
  return (
    <div className="tab-pane">
      <button className="btn primary full" onClick={async () => importFiles(await pickFiles('audio'))}>
        <Upload size={16} /> Importer de la musique / des sons
      </button>
      <VoiceRecorder />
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

function TextTab() {
  return (
    <div className="tab-pane">
      <button className="btn primary full" onClick={() => addTextClip()}>
        <Type size={16} /> Ajouter un texte
      </button>
      <div className="text-grid">
        {TEXT_PRESETS.map((p) => (
          <button
            key={p.id}
            className="text-preset"
            onClick={() =>
              addTextClip(p.style, {
                anim: { inType: p.anim?.inType ?? 'none', outType: p.anim?.outType ?? 'none', inDuration: p.anim?.inDuration ?? 0.5, outDuration: p.anim?.outDuration ?? 0.4 },
                transform: { x: 0, y: p.y ?? 0, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false },
              })
            }
          >
            <span
              className="text-sample"
              style={{
                fontFamily: p.style.fontFamily,
                fontWeight: p.style.bold === false ? 400 : 700,
                fontStyle: p.style.italic ? 'italic' : 'normal',
                color: p.style.color ?? '#fff',
                background: p.style.bgOpacity ? p.style.bgColor : 'transparent',
                WebkitTextStroke: p.style.strokeWidth ? `1px ${p.style.strokeColor}` : undefined,
                textShadow: p.style.shadowColor && p.style.shadow === 1 ? `0 0 8px ${p.style.shadowColor}` : undefined,
              }}
            >
              {p.style.content?.split('\n')[0].slice(0, 14)}
            </span>
            <span className="preset-name">{p.name}</span>
          </button>
        ))}
      </div>
      <p className="hint">Le texte est ajouté au curseur, sur une piste au-dessus de ta vidéo.</p>
    </div>
  );
}

function EffectsTab() {
  const selection = useEditor((s) => s.selection);
  return (
    <div className="tab-pane">
      <button className="btn ghost full" onClick={addAdjustmentClip} title="Un calque qui applique couleur et effets à tout ce qui est en dessous">
        <Layers size={16} /> Calque d'ajustement
      </button>
      <h4 className="pane-title"><Wand2 size={14} /> Filtres</h4>
      {!selection.length && <p className="hint">Sélectionne un clip dans la timeline, puis choisis un filtre.</p>}
      <div className="filter-grid big">
        {FILTERS.map((f) => (
          <button key={f.id} className="filter" disabled={!selection.length} onClick={() => applyFilter(selection, f)}>
            <span className="filter-swatch" style={{ background: f.swatch }} />
            <span>{f.name}</span>
          </button>
        ))}
      </div>
      <p className="hint">Réglages fins (lumière, couleur, LUT, flou, grain, fond vert…) dans le panneau de droite.</p>
    </div>
  );
}

function TransitionsTab() {
  const selection = useEditor((s) => s.selection);
  return (
    <div className="tab-pane">
      <p className="hint">Sélectionne le clip qui <strong>arrive</strong> (le 2e de deux clips collés), puis choisis une transition.</p>
      <div className="trans-grid big">
        {TRANSITIONS.map((t) => (
          <button key={t.id} className="trans" disabled={!selection.length} onClick={() => setTransition(selection, t.id)}>
            <span className="trans-icon">{t.icon}</span>
            <span>{t.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
