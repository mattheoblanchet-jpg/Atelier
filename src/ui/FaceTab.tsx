// Filtres visage : onglet de la bibliothèque (effets façon Snapchat, retouche) et réglages dans l'inspecteur.

import { useEffect, useState } from 'react';
import { ScanFace, Trash2 } from 'lucide-react';
import type { Clip, FaceFx } from '../types';
import { useEditor, toast } from '../state/store';
import { removeFace, setFaceLens, setFaceValues } from '../state/actions';
import { BEAUTY_PRESETS, FACE_CATS, FACE_LENSES, FACE_LENS_BY_ID } from '../engine/face';
import { faceLandmarker, faceModelFailed, faceModelReady } from '../ai/face';
import { useMedia } from '../media/registry';
import { clipEnd } from '../engine/timeline';
import { AnimSlider } from './AnimSlider';
import { ColorInput, Row, Section } from './controls';
import { defaultFace } from '../state/defaults';

/** Clips visés : la sélection, sinon la vidéo ou photo sous la tête de lecture. */
export function faceTargets(): string[] {
  const s = useEditor.getState();
  const sel = s.project.clips.filter((c) => s.selection.includes(c.id) && (c.type === 'video' || c.type === 'image') && !c.placeholder);
  if (sel.length) return sel.map((c) => c.id);
  const order = s.project.tracks.map((t) => t.id);
  const under = s.project.clips
    .filter((c) => (c.type === 'video' || c.type === 'image') && !c.placeholder && s.time >= c.start && s.time < clipEnd(c))
    .sort((a, b) => order.indexOf(a.trackId) - order.indexOf(b.trackId));
  return under.length ? [under[0].id] : [];
}

function useModelStatus() {
  useMedia((s) => s.version);
  useEffect(() => {
    faceLandmarker().catch(() => undefined);
  }, []);
  return faceModelReady() ? 'ready' : faceModelFailed() ? 'failed' : 'loading';
}

export function FaceTab() {
  const [cat, setCat] = useState('Tout');
  const status = useModelStatus();
  const current = useEditor((s) => {
    const c = s.project.clips.find((x) => s.selection.includes(x.id) && (x.type === 'video' || x.type === 'image'));
    return c?.face ?? null;
  });
  const apply = (id: string | null) => {
    const ids = faceTargets();
    if (!ids.length) {
      toast("Ajoute d'abord une vidéo ou une photo avec un visage, puis sélectionne-la.");
      return;
    }
    if (setFaceLens(ids, id)) {
      useEditor.setState({ selection: ids });
      const l = id ? FACE_LENS_BY_ID.get(id) : null;
      if (l?.hint) toast(`${l.icon} ${l.hint}`);
    }
  };
  const preset = (values: Partial<FaceFx>) => {
    const ids = faceTargets();
    if (!ids.length) {
      toast("Ajoute d'abord une vidéo ou une photo avec un visage, puis sélectionne-la.");
      return;
    }
    setFaceValues(ids, values);
    useEditor.setState({ selection: ids });
  };
  const lenses = FACE_LENSES.filter((l) => cat === 'Tout' || l.cat === cat);
  return (
    <div className="tab-pane">
      <p className="hint">
        Les effets suivent automatiquement les visages (jusqu'à 3) de la vidéo sélectionnée, ou de celle sous la tête de lecture. Certains réagissent quand tu ouvres la bouche, lèves les sourcils ou fais un bisou.
      </p>
      {status === 'loading' && <p className="hint face-status">Chargement du suivi du visage…</p>}
      {status === 'failed' && <p className="hint face-status warn">Le suivi du visage n'a pas pu démarrer dans ce navigateur.</p>}
      <div className="chips">
        {['Tout', 'Retouche', ...FACE_CATS].map((c) => (
          <button key={c} className={`chip ${cat === c ? 'active' : ''}`} onClick={() => setCat(c)}>
            {c}
          </button>
        ))}
      </div>
      {(cat === 'Tout' || cat === 'Retouche') && (
        <>
          <h4 className="pane-title">Retouche et maquillage</h4>
          <div className="lens-grid">
            {BEAUTY_PRESETS.map((b) => (
              <button key={b.id} className="lens" onClick={() => preset(b.values)} title={`Appliquer « ${b.name} » (réglable ensuite dans l'onglet Visage à droite)`}>
                <span className="lens-icon">{b.icon}</span>
                <span className="lens-name">{b.name}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {cat !== 'Retouche' && (
        <>
          <h4 className="pane-title">Effets visage</h4>
          <div className="lens-grid">
            <button className={`lens ${current && !current.lens ? 'active' : ''}`} onClick={() => apply(null)} title="Aucun effet (garde la retouche)">
              <span className="lens-icon">⊘</span>
              <span className="lens-name">Aucun</span>
            </button>
            {lenses.map((l) => (
              <button key={l.id} className={`lens ${current?.lens === l.id ? 'active' : ''}`} onClick={() => apply(l.id)} title={l.hint ? `${l.name} — ${l.hint}` : l.name}>
                <span className="lens-icon">{l.icon}</span>
                <span className="lens-name">{l.name}</span>
                {l.hint && <span className="lens-badge" aria-hidden>●</span>}
              </button>
            ))}
          </div>
        </>
      )}
      <p className="hint">Le calcul se fait sur ton appareil : aucune image n'est envoyée sur internet.</p>
    </div>
  );
}

const pct = (v: number) => `${Math.round(v * 100)} %`;

export function FacePanel({ clip: c, ids }: { clip: Clip; ids: string[] }) {
  const status = useModelStatus();
  const f = c.face;
  if (!f) {
    return (
      <div className="face-empty">
        <ScanFace size={28} />
        <p>Ajoute un effet visage (oreilles, lunettes, arc-en-ciel…) ou retouche le visage : peau lisse, yeux, visage affiné, maquillage.</p>
        <div className="row-btns">
          <button className="btn primary" onClick={() => setFaceValues(ids, { ...defaultFace(), smooth: 0.4, glow: 0.2 })}>Retoucher le visage</button>
          <button className="btn ghost" onClick={() => useEditor.setState({ leftTab: 'face' })}>Voir les effets</button>
        </div>
      </div>
    );
  }
  const lens = f.lens ? FACE_LENS_BY_ID.get(f.lens) : null;
  const S = (prop: keyof FaceFx, label: string, min: number, max: number, def = 0) => (
    <AnimSlider clip={c} ids={ids} prop={'face.' + prop} label={label} min={min} max={max} def={def} format={pct} />
  );
  return (
    <>
      {status !== 'ready' && <p className="hint face-status">{status === 'failed' ? "Le suivi du visage n'a pas pu démarrer." : 'Chargement du suivi du visage…'}</p>}
      <Section title="Effet visage" right={<button className="icon-btn tiny" title="Retirer tout le filtre visage" onClick={() => removeFace(ids)}><Trash2 size={12} /></button>}>
        <Row label="Effet">
          <select value={f.lens ?? ''} onChange={(e) => setFaceLens(ids, e.target.value || null)}>
            <option value="">Aucun</option>
            {FACE_CATS.map((cat) => (
              <optgroup key={cat} label={cat}>
                {FACE_LENSES.filter((l) => l.cat === cat).map((l) => (
                  <option key={l.id} value={l.id}>{l.icon} {l.name}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </Row>
        {lens?.hint && <p className="hint">{lens.icon} {lens.hint}</p>}
        {lens && S('amount', 'Taille / intensité', 0, 2, 1)}
      </Section>
      <Section title="Retouche">
        <div className="chips">
          {BEAUTY_PRESETS.map((b) => (
            <button key={b.id} className="chip" onClick={() => setFaceValues(ids, b.values)}>{b.icon} {b.name}</button>
          ))}
        </div>
        {S('smooth', 'Lisser la peau', 0, 1)}
        {S('glow', 'Teint lumineux', 0, 1)}
        {S('eyes', 'Taille des yeux', -1, 1)}
        {S('slim', 'Affiner le visage', -1, 1)}
        {S('chin', 'Menton', -1, 1)}
        {S('nose', 'Affiner le nez', -1, 1)}
        {S('mouth', 'Taille de la bouche', -1, 1)}
        {S('smile', 'Sourire', -1, 1)}
        {S('head', 'Taille de la tête', -1, 1)}
      </Section>
      <Section title="Maquillage" defaultOpen={f.lips > 0 || f.blush > 0 || f.shadow > 0}>
        <Row label="Rouge à lèvres"><ColorInput value={f.lipColor} onChange={(v) => setFaceValues(ids, { lipColor: v }, 'face-lipc')} /></Row>
        {S('lips', 'Intensité des lèvres', 0, 1)}
        <Row label="Blush"><ColorInput value={f.blushColor} onChange={(v) => setFaceValues(ids, { blushColor: v }, 'face-blc')} /></Row>
        {S('blush', 'Intensité du blush', 0, 1)}
        <Row label="Fard à paupières"><ColorInput value={f.shadowColor} onChange={(v) => setFaceValues(ids, { shadowColor: v }, 'face-shc')} /></Row>
        {S('shadow', 'Intensité du fard', 0, 1)}
      </Section>
      <p className="hint">Astuce : le losange à droite d'un réglage l'anime dans le temps (ex. les yeux qui grossissent d'un coup).</p>
    </>
  );
}
