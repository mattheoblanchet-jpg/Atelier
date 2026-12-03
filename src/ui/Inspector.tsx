// Panneau de réglages du clip sélectionné (ou du projet si rien n'est sélectionné).

import { useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Bold, Eye, EyeOff, FlipHorizontal, FlipVertical, Italic, Pipette, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import { curveLut } from '../engine/compositor';
import { autoReframe, removeStabilization, stabilizeClip } from '../ai/motion';
import { endMerge, runJob } from '../state/store';
import type { AnimProp, AnimType, Clip, ColorParams, Mask, MaskType, Project, TextStyle, Wheel } from '../types';
import { update, useEditor } from '../state/store';
import {
  addEffect, applyFilter, duckMusic, matchColor, normalizeClips, setReverse, setSpeedCurve, SPEED_CURVES, clearKeyframes, detachAudio, findSilences, freezeFrame, markBeats, moveEffect, removeEffect, removeSilences,
  setAnimProp, setDuration, setSpeed, setTransition, toggleKeyframe, updateClips, startDrawing, clearDrawing,
} from '../state/actions';
import { BRUSHES } from '../engine/drawing';
import { BRUSH_ICONS } from './DrawingOverlay';
import { EFFECTS, EFFECTS_BY_ID, EFFECT_CATEGORIES } from '../engine/effects';
import { getTransitionSync, loadTransitions, prettyName } from '../engine/gltransitions';
import { FontPicker } from './FontPicker';
import { clipEnd, fmtTime, getProp, keyframeAt } from '../engine/timeline';
import { ColorInput, Row, Section, Segmented, Select, Slider, Toggle } from './controls';
import { ANIM_GROUPS, FILTERS, LOOPS, TRANSITIONS } from './presets';
import { RATIOS } from '../state/defaults';
import { importFiles, pickFiles } from '../persist/session';

type Tab = 'video' | 'text' | 'drawing' | 'color' | 'effects' | 'anim' | 'audio';

const pct = (v: number) => `${Math.round(v * 100)} %`;

export function Inspector() {
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const clips = project.clips.filter((c) => selection.includes(c.id));
  if (!clips.length) return <ProjectSettings project={project} />;
  return <ClipInspector key={clips[0].id} clips={clips} project={project} />;
}

function ClipInspector({ clips, project }: { clips: Clip[]; project: Project }) {
  const c = clips[0];
  const ids = clips.map((x) => x.id);
  const asset = project.assets.find((a) => a.id === c.assetId);
  const tabs: { id: Tab; label: string }[] = [];
  if (c.type === 'text') tabs.push({ id: 'text', label: 'Texte' });
  if (c.type === 'drawing') tabs.push({ id: 'drawing', label: 'Dessin' });
  if (c.type !== 'audio' && c.type !== 'adjust') tabs.push({ id: 'video', label: c.type === 'text' || c.type === 'drawing' ? 'Position' : 'Image' });
  if (c.type !== 'audio') tabs.push({ id: 'color', label: 'Couleur' }, { id: 'effects', label: 'Effets' });
  if (c.type !== 'audio') tabs.push({ id: 'anim', label: 'Animation' });
  else tabs.push({ id: 'anim', label: 'Transition' });
  if (c.type === 'audio' || (c.type === 'video' && asset?.hasAudio)) tabs.push({ id: 'audio', label: 'Audio' });
  const [tab, setTab] = useState<Tab>(tabs[0].id);
  const active = tabs.some((t) => t.id === tab) ? tab : tabs[0].id;

  return (
    <div className="inspector">
      <div className="insp-title">
        <span className={`dot dot-${c.type}`} />
        <input
          className="insp-name"
          value={clips.length > 1 ? `${clips.length} clips sélectionnés` : c.name}
          disabled={clips.length > 1}
          onChange={(e) => updateClips([c.id], (x) => void (x.name = e.target.value), 'name-' + c.id)}
        />
      </div>
      <div className="tabs small">
        {tabs.map((t) => (
          <button key={t.id} className={active === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="insp-body">
        {active === 'text' && c.text && <TextPanel clip={c} ids={ids} />}
        {active === 'drawing' && <DrawingPanel clip={c} ids={ids} />}
        {active === 'video' && <TransformPanel clip={c} ids={ids} project={project} />}
        {active === 'color' && <ColorPanel clip={c} ids={ids} project={project} />}
        {active === 'effects' && <EffectsPanel clip={c} ids={ids} />}
        {active === 'anim' && <AnimPanel clip={c} ids={ids} />}
        {active === 'audio' && <AudioPanel clip={c} ids={ids} />}
      </div>
    </div>
  );
}

// ---------- Propriété animable (images clés) ----------

function AnimSlider(props: {
  clip: Clip;
  ids: string[];
  prop: AnimProp | string;
  label: string;
  min: number;
  max: number;
  step?: number;
  def: number;
  format?: (v: number) => string;
}) {
  const time = useEditor((s) => s.time);
  const { clip: c, prop } = props;
  const lt = Math.min(Math.max(time - c.start, 0), c.duration);
  const inside = time >= c.start && time <= clipEnd(c);
  const has = !!c.keyframes[prop]?.length;
  const at = keyframeAt(c, prop, lt, 0.5 / 30) >= 0;
  const value = getProp(c, prop, lt);
  return (
    <Slider
      label={props.label}
      value={value}
      min={props.min}
      max={props.max}
      step={props.step}
      format={props.format}
      defaultValue={props.def}
      onChange={(v, key) => {
        const s = useEditor.getState();
        const local: Record<string, number> = {};
        for (const id of props.ids) {
          const x = s.project.clips.find((k) => k.id === id);
          if (x) local[id] = Math.min(Math.max(s.time - x.start, 0), x.duration);
        }
        setAnimProp(props.ids, prop, v, local, key);
      }}
      keyframe={{
        active: at,
        has,
        onToggle: () => {
          if (!inside) {
            useEditor.setState({ time: Math.min(Math.max(time, c.start), clipEnd(c) - 1e-3) });
          }
          toggleKeyframe(c.id, prop, lt);
        },
      }}
    />
  );
}

// ---------- Onglets ----------

function TransformPanel({ clip: c, ids, project }: { clip: Clip; ids: string[]; project: Project }) {
  const upd = (fn: (x: Clip) => void, key?: string) => updateClips(ids, fn, key);
  const isMedia = c.type === 'video' || c.type === 'audio';
  return (
    <>
      <Section title="Transformation">
        <AnimSlider clip={c} ids={ids} prop="x" label="Position X" min={-1} max={1} def={0} />
        <AnimSlider clip={c} ids={ids} prop="y" label="Position Y" min={-1} max={1} def={0} />
        <AnimSlider clip={c} ids={ids} prop="scale" label="Échelle" min={0.05} max={5} def={1} format={pct} />
        <AnimSlider clip={c} ids={ids} prop="rotation" label="Rotation" min={-180} max={180} step={0.5} def={0} format={(v) => `${Math.round(v)}°`} />
        <AnimSlider clip={c} ids={ids} prop="opacity" label="Opacité" min={0} max={1} def={1} format={pct} />
        <Row label="Miroir">
          <button className={`chip ${c.transform.flipH ? 'active' : ''}`} onClick={() => upd((x) => void (x.transform.flipH = !x.transform.flipH))}>
            <FlipHorizontal size={14} /> Horizontal
          </button>
          <button className={`chip ${c.transform.flipV ? 'active' : ''}`} onClick={() => upd((x) => void (x.transform.flipV = !x.transform.flipV))}>
            <FlipVertical size={14} /> Vertical
          </button>
        </Row>
        <p className="hint">Astuce : dans l'aperçu, glisse pour déplacer ; molette ou pincement à deux doigts pour zoomer (et tourner sur iPad). Le losange ◆ crée une image clé pour animer.</p>
      </Section>
      {c.type !== 'text' && (
        <Section title="Cadrage">
          <Row label="Remplissage">
            <Segmented
              value={c.fit}
              options={[
                { value: 'contain', label: 'Adapter', title: "Toute l'image est visible" },
                { value: 'cover', label: 'Remplir', title: "L'image remplit le cadre (bords coupés)" },
                { value: 'fill', label: 'Étirer', title: "L'image est déformée pour remplir le cadre" },
              ]}
              onChange={(v) => upd((x) => void (x.fit = v))}
            />
          </Row>
          <Row label="Fond flou">
            <Toggle checked={c.bgBlur} onChange={(v) => upd((x) => void (x.bgBlur = v))} />
          </Row>
          <Slider label="Rogner à gauche" value={c.crop.left} min={0} max={0.45} defaultValue={0} format={pct} onChange={(v, k) => upd((x) => void (x.crop.left = v), k)} />
          <Slider label="Rogner à droite" value={c.crop.right} min={0} max={0.45} defaultValue={0} format={pct} onChange={(v, k) => upd((x) => void (x.crop.right = v), k)} />
          <Slider label="Rogner en haut" value={c.crop.top} min={0} max={0.45} defaultValue={0} format={pct} onChange={(v, k) => upd((x) => void (x.crop.top = v), k)} />
          <Slider label="Rogner en bas" value={c.crop.bottom} min={0} max={0.45} defaultValue={0} format={pct} onChange={(v, k) => upd((x) => void (x.crop.bottom = v), k)} />
        </Section>
      )}
      {(c.type === 'video' || c.type === 'image') && <AiVisionSection clip={c} ids={ids} project={project} />}
      {c.type !== 'text' && <MaskSection clip={c} ids={ids} />}
      <Section title="Fusion">
        <Row label="Mode">
          <Select
            value={c.blend}
            options={[
              { value: 'normal', label: 'Normal' },
              { value: 'screen', label: 'Superposition claire (écran)' },
              { value: 'multiply', label: 'Produit' },
              { value: 'add', label: 'Addition (lumière)' },
              { value: 'lighten', label: 'Éclaircir' },
              { value: 'darken', label: 'Assombrir' },
            ]}
            onChange={(v) => upd((x) => void (x.blend = v))}
          />
        </Row>
      </Section>
      <Section title={isMedia ? 'Vitesse' : 'Durée'}>
        {isMedia ? (
          <>
            <Slider label="Vitesse" value={c.speed} min={0.1} max={8} step={0.05} defaultValue={1} format={(v) => `×${v.toFixed(2)}`} onChange={(v, k) => setSpeed(ids, v, k)} />
            <SpeedCurveSection clip={c} ids={ids} />
            {c.type === 'video' && (
              <button className="btn ghost full" onClick={() => freezeFrame(useEditor.getState().time)}>
                Arrêt sur image au curseur (2 s)
              </button>
            )}
            <div className="chips">
              {[0.25, 0.5, 1, 1.5, 2, 4].map((s) => (
                <button key={s} className={`chip ${Math.abs(c.speed - s) < 1e-3 ? 'active' : ''}`} onClick={() => setSpeed(ids, s, 'speed-' + s)}>
                  ×{s}
                </button>
              ))}
            </div>
          </>
        ) : (
          <Slider label="Durée (s)" value={c.duration} min={1 / project.fps} max={60} step={0.1} onChange={(v, k) => setDuration(ids, v, k)} format={(v) => `${v.toFixed(1)} s`} />
        )}
      </Section>
    </>
  );
}

function ColorPanel({ clip: c, ids, project }: { clip: Clip; ids: string[]; project: Project }) {
  const setColor = (patch: Partial<ColorParams>, key?: string) =>
    updateClips(ids, (x) => {
      Object.assign(x.color, patch);
      x.filterName = null;
    }, key);
  const col = c.color;
  const luts = project.assets.filter((a) => a.kind === 'lut');
  const S = (k: keyof ColorParams, label: string, min: number, max: number, step = 0.01) => (
    <AnimSlider clip={c} ids={ids} prop={`color.${k}`} label={label} min={min} max={max} step={step} def={0} />
  );
  return (
    <>
      <Section title="Filtres">
        <div className="filter-grid">
          {FILTERS.map((f) => (
            <button key={f.id} className={`filter ${(c.filterName ?? 'none') === f.id ? 'active' : ''}`} onClick={() => applyFilter(ids, f)}>
              <span className="filter-swatch" style={{ background: f.swatch }} />
              <span>{f.name}</span>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Lumière">
        {S('exposure', 'Exposition', -2, 2)}
        {S('contrast', 'Contraste', -1, 1)}
        {S('highlights', 'Hautes lumières', -1, 1)}
        {S('shadows', 'Ombres', -1, 1)}
        {S('fade', 'Délavé (noirs relevés)', 0, 1)}
      </Section>
      <Section title="Couleur">
        {S('saturation', 'Saturation', -1, 1)}
        {S('vibrance', 'Vibrance', -1, 1)}
        {S('temperature', 'Température', -1, 1)}
        {S('tint', 'Teinte (vert / magenta)', -1, 1)}
        {S('hue', 'Rotation des teintes', -180, 180, 1)}
      </Section>
      <Section title="Virage partiel (split toning)" defaultOpen={false}>
        <Row label="Ombres"><ColorInput value={col.splitShadow} onChange={(v) => setColor({ splitShadow: v }, 'split-s')} /></Row>
        <Row label="Hautes lumières"><ColorInput value={col.splitHighlight} onChange={(v) => setColor({ splitHighlight: v }, 'split-h')} /></Row>
        {S('splitAmount', 'Intensité', 0, 1)}
      </Section>
      <WheelsSection clip={c} ids={ids} />
      <CurvesSection clip={c} ids={ids} />
      <MatchSection clip={c} ids={ids} project={project} />
      <Section title="LUT (étalonnage pro)" defaultOpen={!!col.lutId}>
        <Row label="LUT">
          <Select
            value={col.lutId ?? ''}
            options={[{ value: '', label: 'Aucune' }, ...luts.map((l) => ({ value: l.id, label: l.name }))]}
            onChange={(v) => setColor({ lutId: v || null })}
          />
        </Row>
        {col.lutId && <Slider label="Intensité" value={col.lutAmount} min={0} max={1} defaultValue={1} format={pct} onChange={(v, k) => setColor({ lutAmount: v }, k)} />}
        <button
          className="btn ghost full"
          onClick={async () => {
            const added = await importFiles(await pickFiles('lut'));
            const lut = added.find((a) => a.kind === 'lut');
            if (lut) setColor({ lutId: lut.id, lutAmount: 1 });
          }}
        >
          <Upload size={14} /> Importer une LUT (.cube)
        </button>
      </Section>
    </>
  );
}

function EffectsPanel({ clip: c, ids }: { clip: Clip; ids: string[] }) {
  const setChroma = (patch: Partial<Clip['chroma']>, key?: string) => updateClips(ids, (x) => void Object.assign(x.chroma, patch), key);
  const hasDropper = 'EyeDropper' in window;
  return (
    <>
      <EffectStack clip={c} ids={ids} />
      <Section title="Réglages de base">
        <AnimSlider clip={c} ids={ids} prop="effects.blur" label="Flou" min={0} max={1} def={0} format={pct} />
        <AnimSlider clip={c} ids={ids} prop="effects.sharpen" label="Netteté" min={0} max={1} def={0} format={pct} />
        <AnimSlider clip={c} ids={ids} prop="effects.vignette" label="Vignette" min={0} max={1} def={0} format={pct} />
        <AnimSlider clip={c} ids={ids} prop="effects.grain" label="Grain de film" min={0} max={1} def={0} format={pct} />
      </Section>
      {c.type !== 'adjust' && (
        <Section title="Incrustation (fond vert)" right={<Toggle checked={c.chroma.enabled} onChange={(v) => setChroma({ enabled: v })} />}>
          <Row label="Couleur à retirer">
            <ColorInput value={c.chroma.color} onChange={(v) => setChroma({ color: v }, 'chroma-color')} />
            {hasDropper && (
              <button
                className="icon-btn"
                title="Pipette : clique sur la couleur du fond dans l'aperçu"
                onClick={async () => {
                  try {
                    const r = await new (window as unknown as { EyeDropper: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper().open();
                    setChroma({ color: r.sRGBHex, enabled: true });
                  } catch {
                    /* annulé */
                  }
                }}
              >
                <Pipette size={15} />
              </button>
            )}
          </Row>
          <Slider label="Tolérance" value={c.chroma.similarity} min={0} max={1} defaultValue={0.35} onChange={(v, k) => setChroma({ similarity: v }, k)} />
          <Slider label="Douceur des bords" value={c.chroma.smoothness} min={0} max={1} defaultValue={0.1} onChange={(v, k) => setChroma({ smoothness: v }, k)} />
          <Slider label="Suppression du débordement" value={c.chroma.spill} min={0} max={1} defaultValue={0.3} onChange={(v, k) => setChroma({ spill: v }, k)} />
        </Section>
      )}
    </>
  );
}

function DrawingPanel({ clip: c, ids }: { clip: Clip; ids: string[] }) {
  const d = c.drawing;
  const used = useMemo(() => [...new Set((d?.strokes ?? []).map((s) => s.brush))], [d?.strokes]);
  if (!d) return null;
  const upd = (fn: (x: Clip) => void, key?: string) => updateClips(ids, fn, key);
  return (
    <>
      <Section title="Dessin">
        <button className="btn primary full" onClick={() => startDrawing(c.id)}>✏️ Modifier le dessin</button>
        <p className="hint">
          {d.strokes.length} trait{d.strokes.length > 1 ? 's' : ''}
          {used.length > 0 && ' · '}
          {used.map((b) => {
            const Icon = BRUSH_ICONS[b];
            return (
              <span key={b} className="brush-used" title={BRUSHES.find((x) => x.id === b)?.name}>
                <Icon size={12} />
              </span>
            );
          })}
        </p>
        <p className="hint">Déplace, agrandis ou tourne le dessin dans l'onglet Position (ou directement dans l'aperçu). Les animations d'entrée et de sortie marchent aussi.</p>
      </Section>
      <Section title="Apparition">
        <Segmented
          value={d.reveal}
          options={[
            { value: 'none', label: "D'un coup" },
            { value: 'draw', label: 'Tracé animé', title: 'Le dessin se trace sous tes yeux, trait après trait' },
          ]}
          onChange={(v) => upd((x) => void (x.drawing && (x.drawing.reveal = v)))}
        />
        {d.reveal === 'draw' && (
          <Slider label="Durée du tracé" value={d.revealDuration} min={0.2} max={Math.max(1, Math.min(30, c.duration))} step={0.1} format={(v) => `${v.toFixed(1)} s`}
            onChange={(v, k) => upd((x) => void (x.drawing && (x.drawing.revealDuration = v)), k)} />
        )}
      </Section>
      <Section title="Effacer" defaultOpen={false}>
        <button className="btn danger full" disabled={!d.strokes.length} onClick={() => clearDrawing(c.id)}><Trash2 size={14} /> Effacer tous les traits</button>
      </Section>
    </>
  );
}

function AnimPanel({ clip: c, ids }: { clip: Clip; ids: string[] }) {
  const upd = (fn: (x: Clip) => void, key?: string) => updateClips(ids, fn, key);
  const props = Object.keys(c.keyframes).filter((k) => c.keyframes[k]?.length);
  const base: Record<string, string> = { x: 'Position X', y: 'Position Y', scale: 'Échelle', rotation: 'Rotation', opacity: 'Opacité', volume: 'Volume' };
  const names = new Proxy(base, {
    get: (o, k: string) => o[k] ?? (k.startsWith('fx.') ? `Effet ${EFFECTS_BY_ID.get(c.fx.find((e) => e.id === k.split('.')[1])?.type ?? '')?.name ?? ''} · ${k.split('.')[2]}` : k.replace('color.', 'Couleur · ').replace('mask.', 'Masque · ').replace('effects.', 'Effet · ')),
  });
  return (
    <>
      <TransitionSection clip={c} ids={ids} />
      {c.type !== 'audio' && (
        <>
          <Section title="Animation d'entrée">
            <Row label="Type"><AnimSelect value={c.anim.inType} onChange={(v) => upd((x) => void (x.anim.inType = v))} /></Row>
            {c.anim.inType !== 'none' && <Slider label="Durée" value={c.anim.inDuration} min={0.1} max={3} step={0.05} format={(v) => `${v.toFixed(2)} s`} onChange={(v, k) => upd((x) => void (x.anim.inDuration = v), k)} />}
          </Section>
          <Section title="Animation de sortie">
            <Row label="Type"><AnimSelect value={c.anim.outType} onChange={(v) => upd((x) => void (x.anim.outType = v))} /></Row>
            {c.anim.outType !== 'none' && <Slider label="Durée" value={c.anim.outDuration} min={0.1} max={3} step={0.05} format={(v) => `${v.toFixed(2)} s`} onChange={(v, k) => upd((x) => void (x.anim.outDuration = v), k)} />}
          </Section>
          <Section title="Animation en boucle">
            <Row label="Type">
              <Select value={c.anim.loopType} options={LOOPS.map((a) => ({ value: a.id, label: a.name }))} onChange={(v) => upd((x) => void (x.anim.loopType = v))} />
            </Row>
            {c.anim.loopType !== 'none' && (
              <>
                <Slider label="Vitesse" value={c.anim.loopSpeed} min={0.1} max={5} step={0.05} defaultValue={1} format={(v) => `${v.toFixed(2)}/s`} onChange={(v, k) => upd((x) => void (x.anim.loopSpeed = v), k)} />
                <Slider label="Intensité" value={c.anim.loopAmount} min={0} max={3} step={0.05} defaultValue={1} onChange={(v, k) => upd((x) => void (x.anim.loopAmount = v), k)} />
              </>
            )}
          </Section>
        </>
      )}
      <Section title="Images clés">
        {props.length === 0 ? (
          <p className="hint">Aucune image clé. Clique sur ◆ à côté d'un réglage (position, échelle, opacité, volume…) pour enregistrer sa valeur à cet instant, avance dans le temps, change la valeur : l'animation se crée toute seule.</p>
        ) : (
          props.map((k) => (
            <Row key={k} label={`${names[k]} · ${c.keyframes[k]!.length}`}>
              <Select
                value={c.keyframes[k]![0].ease}
                options={[{ value: 'ease', label: 'Adouci' }, { value: 'linear', label: 'Linéaire' }, { value: 'hold', label: 'Par paliers' }]}
                onChange={(v) => upd((x) => x.keyframes[k]?.forEach((kf) => (kf.ease = v)))}
              />
              <button className="icon-btn danger" title="Supprimer ces images clés" onClick={() => clearKeyframes(c.id, k)}>
                <Trash2 size={14} />
              </button>
            </Row>
          ))
        )}
      </Section>
    </>
  );
}

function AudioPanel({ clip: c, ids }: { clip: Clip; ids: string[] }) {
  const upd = (fn: (x: Clip) => void, key?: string) => updateClips(ids, fn, key);
  return (
    <>
      <Section title="Son">
        <AnimSlider clip={c} ids={ids} prop="volume" label="Volume" min={0} max={4} def={1} format={(v) => (v <= 0.0001 ? '-∞ dB' : `${(20 * Math.log10(v)).toFixed(1)} dB`)} />
        <Row label="Muet"><Toggle checked={c.muted} onChange={(v) => upd((x) => void (x.muted = v))} /></Row>
        <Slider label="Fondu d'entrée" value={c.fadeIn} min={0} max={Math.min(10, c.duration)} step={0.05} defaultValue={0} format={(v) => `${v.toFixed(2)} s`} onChange={(v, k) => upd((x) => void (x.fadeIn = v), k)} />
        <Slider label="Fondu de sortie" value={c.fadeOut} min={0} max={Math.min(10, c.duration)} step={0.05} defaultValue={0} format={(v) => `${v.toFixed(2)} s`} onChange={(v, k) => upd((x) => void (x.fadeOut = v), k)} />
        {c.type === 'video' && (
          <button className="btn ghost full" onClick={() => detachAudio(c.id)}>
            Détacher le son sur une piste audio
          </button>
        )}
      </Section>
      <AudioFxSection clip={c} ids={ids} />
      <Section title="Niveaux automatiques">
        <button className="btn ghost full" onClick={() => normalizeClips(ids)}>Harmoniser le volume (norme YouTube)</button>
        <button className="btn ghost full" onClick={() => duckMusic(ids)} title="Sélectionne ta musique puis clique : elle baisse quand tu parles">
          Baisser cette musique quand je parle
        </button>
        <p className="hint">Pour la baisse automatique, sélectionne le clip de <strong>musique</strong> : l'outil écoute les autres clips et crée les images clés de volume.</p>
      </Section>
      <SilenceSection clip={c} />
      <Section title="Vitesse">
        <Slider label="Vitesse" value={c.speed} min={0.1} max={8} step={0.05} defaultValue={1} format={(v) => `×${v.toFixed(2)}`} onChange={(v, k) => setSpeed(ids, v, k)} />
      </Section>
    </>
  );
}

function TextPanel({ clip: c, ids }: { clip: Clip; ids: string[] }) {
  const t = c.text!;
  const set = (patch: Partial<TextStyle>, key?: string) =>
    updateClips(ids, (x) => {
      if (!x.text) return;
      Object.assign(x.text, patch);
      if (patch.content !== undefined) x.name = (patch.content.split('\n')[0] || 'Texte').slice(0, 40);
    }, key);
  return (
    <>
      <Section title="Texte">
        <textarea className="text-area" value={t.content} rows={3} onChange={(e) => set({ content: e.target.value }, 'text-content-' + c.id)} />
        <Row label="Police">
          <FontPicker value={t.fontFamily} onChange={(f) => set({ fontFamily: f })} />
        </Row>
        <Slider label="Taille" value={t.fontSize} min={10} max={400} step={1} defaultValue={72} onChange={(v, k) => set({ fontSize: v }, k)} />
        <Row label="Couleur"><ColorInput value={t.color} onChange={(v) => set({ color: v }, 'tc')} /></Row>
        <Row label="Style">
          <button className={`chip ${t.bold ? 'active' : ''}`} onClick={() => set({ bold: !t.bold })}><Bold size={14} /></button>
          <button className={`chip ${t.italic ? 'active' : ''}`} onClick={() => set({ italic: !t.italic })}><Italic size={14} /></button>
          <button className={`chip ${t.uppercase ? 'active' : ''}`} onClick={() => set({ uppercase: !t.uppercase })}>AA</button>
        </Row>
        <Row label="Alignement">
          <Segmented value={t.align} options={[{ value: 'left', label: 'Gauche' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Droite' }]} onChange={(v) => set({ align: v })} />
        </Row>
        <Slider label="Espacement des lettres" value={t.letterSpacing} min={-5} max={40} step={0.5} defaultValue={0} onChange={(v, k) => set({ letterSpacing: v }, k)} />
        <Slider label="Interligne" value={t.lineHeight} min={0.7} max={2.5} step={0.05} defaultValue={1.15} onChange={(v, k) => set({ lineHeight: v }, k)} />
      </Section>
      <Section title="Contour et ombre">
        <Row label="Couleur du contour"><ColorInput value={t.strokeColor} onChange={(v) => set({ strokeColor: v }, 'tsc')} /></Row>
        <Slider label="Épaisseur du contour" value={t.strokeWidth} min={0} max={20} step={0.5} defaultValue={0} onChange={(v, k) => set({ strokeWidth: v }, k)} />
        <Row label="Couleur de l'ombre"><ColorInput value={t.shadowColor} onChange={(v) => set({ shadowColor: v }, 'tshc')} /></Row>
        <Slider label="Ombre / lueur" value={t.shadow} min={0} max={1} defaultValue={0.4} format={pct} onChange={(v, k) => set({ shadow: v }, k)} />
      </Section>
      <Section title="Fond">
        <Row label="Couleur"><ColorInput value={t.bgColor} onChange={(v) => set({ bgColor: v }, 'tbg')} /></Row>
        <Slider label="Opacité du fond" value={t.bgOpacity} min={0} max={1} defaultValue={0} format={pct} onChange={(v, k) => set({ bgOpacity: v }, k)} />
        <Slider label="Marge" value={t.bgPadding} min={0} max={120} step={1} defaultValue={24} onChange={(v, k) => set({ bgPadding: v }, k)} />
        <Slider label="Arrondi" value={t.bgRadius} min={0} max={100} step={1} defaultValue={12} onChange={(v, k) => set({ bgRadius: v }, k)} />
      </Section>
      <Section title="Durée">
        <Slider label="Durée (s)" value={c.duration} min={0.1} max={60} step={0.1} onChange={(v, k) => setDuration(ids, v, k)} format={(v) => `${v.toFixed(1)} s`} />
      </Section>
    </>
  );
}

// ---------- Réglages du projet ----------

const RESOLUTIONS = [
  { id: '720', label: '720p', short: 720 },
  { id: '1080', label: '1080p (Full HD)', short: 1080 },
  { id: '1440', label: '1440p (2K)', short: 1440 },
  { id: '2160', label: '2160p (4K)', short: 2160 },
];

function ProjectSettings({ project: p }: { project: Project }) {
  const ratio = RATIOS.find((r) => Math.abs(r.w / r.h - p.width / p.height) < 0.01)?.id ?? '16:9';
  const short = Math.min(p.width, p.height);
  const setFormat = (ratioId: string, shortSide: number) => {
    const r = RATIOS.find((x) => x.id === ratioId)!;
    const k = shortSide / Math.min(r.w, r.h);
    const even = (n: number) => Math.round(n / 2) * 2;
    update((d) => {
      d.width = even(r.w * k);
      d.height = even(r.h * k);
    });
  };
  return (
    <div className="inspector">
      <div className="insp-title"><span className="dot" />Projet</div>
      <div className="insp-body">
        <Section title="Format">
          <div className="ratio-grid">
            {RATIOS.map((r) => (
              <button key={r.id} className={`ratio ${ratio === r.id ? 'active' : ''}`} onClick={() => setFormat(r.id, short)}>
                <span className="ratio-box" style={{ aspectRatio: `${r.w} / ${r.h}` }} />
                <span>{r.label}</span>
              </button>
            ))}
          </div>
          <Row label="Résolution">
            <Select
              value={String(RESOLUTIONS.find((x) => x.short === short)?.short ?? 1080)}
              options={RESOLUTIONS.map((x) => ({ value: String(x.short), label: x.label }))}
              onChange={(v) => setFormat(ratio, parseInt(v, 10))}
            />
          </Row>
          <Row label="Images / seconde">
            <Select
              value={String(p.fps)}
              options={[24, 25, 30, 50, 60].map((f) => ({ value: String(f), label: `${f} i/s` }))}
              onChange={(v) => update((d) => void (d.fps = parseInt(v, 10)))}
            />
          </Row>
          <Row label="Couleur de fond"><ColorInput value={p.background} onChange={(v) => update((d) => void (d.background = v), 'bg')} /></Row>
          <p className="hint">{p.width} × {p.height} px · {p.fps} i/s</p>
        </Section>
        <Section title={`Repères (${p.markers.length})`} defaultOpen={p.markers.length > 0}>
          {p.markers.length === 0 && <p className="hint">Ajoute des repères avec M : ils servent de chapitres YouTube et d'aide au montage.</p>}
          {[...p.markers].sort((a, b) => a.t - b.t).map((m) => (
            <div key={m.id} className="marker-row">
              <button className="chip" onClick={() => useEditor.setState({ time: m.t })}>{fmtTime(m.t)}</button>
              <input className="text-input" value={m.label} onChange={(e) => update((d) => { const x = d.markers.find((k) => k.id === m.id); if (x) x.label = e.target.value; }, 'marker-' + m.id)} onBlur={endMerge} />
              <button className="icon-btn tiny danger" onClick={() => update((d) => void (d.markers = d.markers.filter((k) => k.id !== m.id)))}><Trash2 size={12} /></button>
            </div>
          ))}
        </Section>
        <Section title="Raccourcis clavier" defaultOpen={false}>
          <ul className="shortcuts">
            <li><kbd>Espace</kbd> Lecture / pause</li>
            <li><kbd>S</kbd> Couper au curseur</li>
            <li><kbd>Suppr</kbd> Supprimer · <kbd>Maj</kbd>+<kbd>Suppr</kbd> sans laisser de trou</li>
            <li><kbd>Ctrl/Cmd</kbd>+<kbd>Z</kbd> Annuler · <kbd>Maj</kbd> pour rétablir</li>
            <li><kbd>Ctrl/Cmd</kbd>+<kbd>C</kbd>/<kbd>V</kbd>/<kbd>D</kbd> Copier, coller, dupliquer</li>
            <li><kbd>←</kbd>/<kbd>→</kbd> Image par image · <kbd>Maj</kbd> pour 1 s</li>
            <li><kbd>M</kbd> Repère · <kbd>N</kbd> Aimantation</li>
            <li><kbd>+</kbd>/<kbd>-</kbd> Zoom de la timeline</li>
            <li><kbd>Ctrl/Cmd</kbd>+<kbd>E</kbd> Exporter</li>
          </ul>
        </Section>
      </div>
    </div>
  );
}

// ---------- Sélecteur d'animation groupé ----------

function AnimSelect({ value, onChange }: { value: AnimType; onChange: (v: AnimType) => void }) {
  return (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value as AnimType)}>
      {ANIM_GROUPS.map((g) => (
        <optgroup key={g.label} label={g.label}>
          {g.items.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

// ---------- Transition ----------

function TransitionSection({ clip: c, ids }: { clip: Clip; ids: string[] }) {
  const upd = (fn: (x: Clip) => void, key?: string) => updateClips(ids, fn, key);
  const [, force] = useState(0);
  const tr = c.transition;
  const gl = tr?.type.startsWith('gl:') ? getTransitionSync(tr.type.slice(3)) : null;
  if (tr?.type.startsWith('gl:') && !gl) loadTransitions().then(() => force((v) => v + 1)).catch(() => undefined);
  const classic = TRANSITIONS.find((t) => t.id === tr?.type);
  const name = !tr ? 'Aucune' : classic ? classic.name : gl ? prettyName(gl.n) : tr.type.slice(3);
  return (
    <Section title="Transition (depuis le clip précédent)">
      <Row label="Actuelle">
        <span className="chip static">{name}</span>
        <button className="btn ghost" onClick={() => useEditor.setState({ leftTab: 'transitions' })}>Choisir…</button>
        {tr && (
          <button className="icon-btn danger" title="Retirer la transition" onClick={() => setTransition(ids, 'none')}>
            <Trash2 size={14} />
          </button>
        )}
      </Row>
      {tr && (
        <Slider label="Durée" value={tr.duration} min={0.1} max={4} step={0.05} format={(v) => `${v.toFixed(2)} s`}
          onChange={(v, k) => upd((x) => void (x.transition && (x.transition.duration = v)), k)} />
      )}
      {gl && gl.d && <p className="hint">{gl.d}</p>}
      {gl &&
        Object.entries(gl.k).map(([k, p]) => {
          const cur = tr?.params?.[k] ?? p.d;
          if (p.t === 'float' || p.t === 'int') {
            return (
              <Slider key={k} label={p.h ? p.h.slice(0, 60) : k} value={Number(cur ?? 0)} min={p.min ?? 0} max={p.max ?? Math.max(1, Number(p.d ?? 1) * 2)}
                step={p.t === 'int' ? 1 : p.ste ?? 0.01} defaultValue={Number(p.d ?? 0)}
                onChange={(v, key) => upd((x) => { if (x.transition) x.transition.params = { ...(x.transition.params ?? {}), [k]: v }; }, key)} />
            );
          }
          if (p.t === 'bool') {
            return (
              <Row key={k} label={p.h ? p.h.slice(0, 60) : k}>
                <Toggle checked={!!cur} onChange={(v) => upd((x) => { if (x.transition) x.transition.params = { ...(x.transition.params ?? {}), [k]: v }; })} />
              </Row>
            );
          }
          if (p.c && Array.isArray(cur)) {
            const hex = '#' + (cur as number[]).slice(0, 3).map((n) => Math.round(Math.min(1, Math.max(0, n)) * 255).toString(16).padStart(2, '0')).join('');
            return (
              <Row key={k} label={p.h ? p.h.slice(0, 60) : k}>
                <ColorInput value={hex} onChange={(v) => {
                  const n = parseInt(v.slice(1), 16);
                  const rgb = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
                  upd((x) => { if (x.transition) x.transition.params = { ...(x.transition.params ?? {}), [k]: (cur as number[]).length === 4 ? [...rgb, 1] : rgb }; }, 'trcol-' + k);
                }} />
              </Row>
            );
          }
          return null;
        })}
      <p className="hint">La transition se joue entre ce clip et celui qui le précède, s'ils sont collés sur la même piste.</p>
    </Section>
  );
}

// ---------- Masque ----------

const MASKS: { value: MaskType; label: string }[] = [
  { value: 'none', label: 'Aucun' },
  { value: 'rect', label: 'Rectangle' },
  { value: 'ellipse', label: 'Cercle / ellipse' },
  { value: 'linear', label: 'Linéaire' },
  { value: 'mirror', label: 'Bande (miroir)' },
  { value: 'star', label: 'Étoile' },
  { value: 'heart', label: 'Cœur' },
];

function MaskSection({ clip: c, ids }: { clip: Clip; ids: string[] }) {
  const m = c.mask;
  const set = (patch: Partial<Mask>, key?: string) => updateClips(ids, (x) => void Object.assign(x.mask, patch), key);
  return (
    <Section title="Masque" defaultOpen={m.type !== 'none'}>
      <Row label="Forme"><Select value={m.type} options={MASKS} onChange={(v) => set({ type: v })} /></Row>
      {m.type !== 'none' && (
        <>
          <AnimSlider clip={c} ids={ids} prop="mask.x" label="Position X" min={-0.5} max={0.5} def={0} />
          <AnimSlider clip={c} ids={ids} prop="mask.y" label="Position Y" min={-0.5} max={0.5} def={0} />
          {m.type !== 'linear' && <AnimSlider clip={c} ids={ids} prop="mask.w" label="Largeur" min={0.01} max={1.5} def={0.6} format={pct} />}
          {m.type !== 'linear' && <AnimSlider clip={c} ids={ids} prop="mask.h" label="Hauteur" min={0.01} max={1.5} def={0.6} format={pct} />}
          <AnimSlider clip={c} ids={ids} prop="mask.rotation" label="Rotation" min={-180} max={180} step={1} def={0} format={(v) => `${Math.round(v)}°`} />
          <AnimSlider clip={c} ids={ids} prop="mask.feather" label="Adoucissement" min={0} max={1} def={0.05} />
          {m.type === 'rect' && <Slider label="Arrondi" value={m.roundness} min={0} max={1} defaultValue={0} onChange={(v, k) => set({ roundness: v }, k)} />}
          <Row label="Inverser"><Toggle checked={m.invert} onChange={(v) => set({ invert: v })} /></Row>
        </>
      )}
    </Section>
  );
}

// ---------- Pile d'effets ----------

function EffectStack({ clip: c, ids }: { clip: Clip; ids: string[] }) {
  const [adding, setAdding] = useState('');
  return (
    <Section title={`Effets vidéo (${c.fx.length})`}>
      {c.fx.length === 0 && <p className="hint">Aucun effet. Ajoute-en un ici ou depuis l'onglet « Effets » à gauche (avec aperçu).</p>}
      {c.fx.map((e, i) => {
        const def = EFFECTS_BY_ID.get(e.type);
        if (!def) return null;
        return (
          <div key={e.id} className={`fx-item ${e.enabled ? '' : 'off'}`}>
            <div className="fx-head">
              <strong>{def.name}</strong>
              <span className="ctl-actions">
                <button className="icon-btn tiny" title={e.enabled ? 'Désactiver' : 'Activer'} onClick={() => updateClips([c.id], (x) => { const f = x.fx.find((y) => y.id === e.id); if (f) f.enabled = !f.enabled; })}>
                  {e.enabled ? <Eye size={13} /> : <EyeOff size={13} />}
                </button>
                <button className="icon-btn tiny" title="Monter" disabled={i === 0} onClick={() => moveEffect(c.id, e.id, -1)}><ArrowUp size={13} /></button>
                <button className="icon-btn tiny" title="Descendre" disabled={i === c.fx.length - 1} onClick={() => moveEffect(c.id, e.id, 1)}><ArrowDown size={13} /></button>
                <button className="icon-btn tiny danger" title="Supprimer" onClick={() => removeEffect(c.id, e.id)}><Trash2 size={13} /></button>
              </span>
            </div>
            {e.enabled && def.params.map((p) => (
              <AnimSlider key={p.k} clip={c} ids={[c.id]} prop={`fx.${e.id}.${p.k}`} label={p.label} min={p.min} max={p.max} step={p.step ?? 0.01} def={p.def} />
            ))}
          </div>
        );
      })}
      <Row label="Ajouter">
        <select className="select" value={adding} onChange={(e) => { if (e.target.value) addEffect(ids, e.target.value); setAdding(''); }}>
          <option value="">Choisir un effet…</option>
          {EFFECT_CATEGORIES.map((cat) => (
            <optgroup key={cat} label={cat}>
              {EFFECTS.filter((x) => x.cat === cat).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </optgroup>
          ))}
        </select>
        <button className="icon-btn" title="Parcourir avec aperçu" onClick={() => useEditor.setState({ leftTab: 'effects' })}><Plus size={15} /></button>
      </Row>
    </Section>
  );
}

// ---------- Temps forts et silences ----------

function SilenceSection({ clip: c }: { clip: Clip }) {
  const [db, setDb] = useState(-38);
  const [min, setMin] = useState(0.6);
  const n = findSilences(c.id, db, min).length;
  return (
    <Section title="Outils automatiques">
      <button className="btn ghost full" onClick={() => markBeats(c.id)}>Repérer les temps forts (rythme)</button>
      <Slider label="Seuil de silence" value={db} min={-60} max={-15} step={1} format={(v) => `${v} dB`} onChange={(v) => setDb(v)} />
      <Slider label="Durée minimale" value={min} min={0.2} max={3} step={0.1} format={(v) => `${v.toFixed(1)} s`} onChange={(v) => setMin(v)} />
      <button className="btn ghost full" disabled={!n} onClick={() => removeSilences(c.id, db, min)}>
        Supprimer les silences ({n} trouvé{n > 1 ? 's' : ''})
      </button>
      <p className="hint">Idéal pour les vlogs face caméra : enlève les blancs et rapproche les phrases.</p>
    </Section>
  );
}

// ---------- Traitement du son ----------

function AudioFxSection({ clip: c, ids }: { clip: Clip; ids: string[] }) {
  const fx = c.audioFx;
  const set = (patch: Partial<Clip['audioFx']>, key?: string) => updateClips(ids, (x) => void Object.assign(x.audioFx, patch), key);
  const db = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`;
  return (
    <Section title="Traitement du son">
      <Row label="Voix claire"><Toggle checked={fx.voice} onChange={(v) => set({ voice: v })} /></Row>
      <Slider label="Réduction de bruit" value={fx.denoise} min={0} max={1} defaultValue={0} format={pct} onChange={(v, k) => set({ denoise: v }, k)} />
      <Slider label="Graves" value={fx.eqLow} min={-12} max={12} step={0.5} defaultValue={0} format={db} onChange={(v, k) => set({ eqLow: v }, k)} />
      <Slider label="Médiums" value={fx.eqMid} min={-12} max={12} step={0.5} defaultValue={0} format={db} onChange={(v, k) => set({ eqMid: v }, k)} />
      <Slider label="Aigus" value={fx.eqHigh} min={-12} max={12} step={0.5} defaultValue={0} format={db} onChange={(v, k) => set({ eqHigh: v }, k)} />
      <Slider label="Compression" value={fx.compressor} min={0} max={1} defaultValue={0} format={pct} onChange={(v, k) => set({ compressor: v }, k)} />
      <Slider label="Hauteur de la voix" value={fx.pitch} min={-12} max={12} step={1} defaultValue={0} format={(v) => `${v > 0 ? '+' : ''}${v} demi-tons`} onChange={(v, k) => set({ pitch: v }, k)} />
      <div className="chips">
        {[{ n: 'Normale', p: 0 }, { n: 'Grave', p: -5 }, { n: 'Monstre', p: -10 }, { n: 'Aiguë', p: 5 }, { n: 'Écureuil', p: 10 }].map((v) => (
          <button key={v.n} className={`chip ${fx.pitch === v.p ? 'active' : ''}`} onClick={() => set({ pitch: v.p })}>{v.n}</button>
        ))}
      </div>
      <Slider label="Écho" value={fx.echo} min={0} max={1} defaultValue={0} format={pct} onChange={(v, k) => set({ echo: v }, k)} />
      <Slider label="Réverbération" value={fx.reverb} min={0} max={1} defaultValue={0} format={pct} onChange={(v, k) => set({ reverb: v }, k)} />
    </Section>
  );
}

// ---------- Courbes de vitesse ----------

function SpeedCurveSection({ clip: c, ids }: { clip: Clip; ids: string[] }) {
  const pts = c.speedCurve;
  return (
    <>
      <Row label="Courbe">
        <Select
          value={c.speedCurveName ?? (pts ? 'custom' : 'none')}
          options={[{ value: 'none', label: 'Aucune (vitesse constante)' }, ...SPEED_CURVES.map((s) => ({ value: s.id, label: s.name })), ...(pts && !c.speedCurveName ? [{ value: 'custom', label: 'Personnalisée' }] : [])]}
          onChange={(v) => {
            const cv = SPEED_CURVES.find((s) => s.id === v);
            setSpeedCurve(ids, cv ? cv.points : null, cv ? cv.id : null);
          }}
        />
      </Row>
      {pts && <CurveEditor points={pts} onChange={(np) => setSpeedCurve(ids, np, null)} />}
      <Row label="Lecture à l'envers"><Toggle checked={c.reverse} onChange={(v) => setReverse(ids, v)} /></Row>
    </>
  );
}

/** Petit éditeur de courbe de vitesse : glisse les points verticalement. */
function CurveEditor({ points, onChange }: { points: { x: number; v: number }[]; onChange: (p: { x: number; v: number }[]) => void }) {
  const W = 260;
  const H = 90;
  const maxV = 5;
  const toY = (v: number) => H - (Math.log(v / 0.1) / Math.log(maxV / 0.1)) * H;
  const fromY = (y: number) => 0.1 * Math.pow(maxV / 0.1, (H - y) / H);
  const [drag, setDrag] = useState<number | null>(null);
  const local = useRef(points);
  local.current = points;
  return (
    <svg
      className="curve-editor"
      viewBox={`0 0 ${W} ${H}`}
      onPointerMove={(e) => {
        if (drag === null) return;
        const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
        const y = ((e.clientY - r.top) / r.height) * H;
        const np = local.current.map((q, i) => (i === drag ? { ...q, v: Math.round(fromY(Math.min(H, Math.max(0, y))) * 100) / 100 } : q));
        onChange(np);
      }}
      onPointerUp={() => setDrag(null)}
      onPointerLeave={() => setDrag(null)}
    >
      <line x1={0} x2={W} y1={toY(1)} y2={toY(1)} className="curve-ref" />
      <polyline points={points.map((q) => `${q.x * W},${toY(q.v)}`).join(' ')} className="curve-line" />
      {points.map((q, i) => (
        <circle key={i} cx={q.x * W} cy={toY(q.v)} r={6} className="curve-pt" onPointerDown={(e) => { (e.target as Element).setPointerCapture(e.pointerId); setDrag(i); }}>
          <title>{`×${q.v.toFixed(2)}`}</title>
        </circle>
      ))}
    </svg>
  );
}

// ---------- Roues chromatiques ----------

function WheelPad({ label, value, onChange }: { label: string; value: Wheel; onChange: (w: Wheel, key: string) => void }) {
  const [key] = useState(() => 'wheel-' + Math.random());
  const ref = useRef<HTMLDivElement>(null);
  const move = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    let x = ((e.clientX - r.left) / r.width) * 2 - 1;
    let y = -(((e.clientY - r.top) / r.height) * 2 - 1);
    const d = Math.hypot(x, y);
    if (d > 1) {
      x /= d;
      y /= d;
    }
    onChange({ ...value, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 }, key);
  };
  return (
    <div className="wheel">
      <div
        ref={ref}
        className="wheel-pad"
        onPointerDown={(e) => { (e.target as Element).setPointerCapture(e.pointerId); move(e); }}
        onPointerMove={(e) => e.buttons && move(e)}
        onPointerUp={endMerge}
        onDoubleClick={() => onChange({ x: 0, y: 0, l: value.l }, key + 'r')}
        title="Glisse vers une couleur · double-clic pour recentrer"
      >
        <span className="wheel-dot" style={{ left: `${50 + value.x * 50}%`, top: `${50 - value.y * 50}%` }} />
      </div>
      <span className="ctl-label">{label}</span>
      <input type="range" min={-1} max={1} step={0.01} value={value.l}
        style={{ '--pct': `${(value.l + 1) * 50}%` } as React.CSSProperties}
        onChange={(e) => onChange({ ...value, l: parseFloat(e.target.value) }, key + 'l')} onPointerUp={endMerge}
        onDoubleClick={() => onChange({ ...value, l: 0 }, key + 'l0')} title="Luminosité" />
    </div>
  );
}

function WheelsSection({ clip: c, ids }: { clip: Clip; ids: string[] }) {
  const w = c.color.wheels;
  const set = (k: 'lift' | 'gamma' | 'gain', v: Wheel, key: string) => updateClips(ids, (x) => { x.color.wheels[k] = v; x.filterName = null; }, key);
  const used = [w.lift, w.gamma, w.gain].some((x) => x.x || x.y || x.l);
  return (
    <Section title="Roues chromatiques" defaultOpen={used}
      right={used ? <button className="icon-btn tiny" title="Réinitialiser" onClick={() => updateClips(ids, (x) => void (x.color.wheels = { lift: { x: 0, y: 0, l: 0 }, gamma: { x: 0, y: 0, l: 0 }, gain: { x: 0, y: 0, l: 0 } }))}><RotateCcw size={11} /></button> : null}>
      <div className="wheels">
        <WheelPad label="Ombres" value={w.lift} onChange={(v, k) => set('lift', v, k)} />
        <WheelPad label="Tons moyens" value={w.gamma} onChange={(v, k) => set('gamma', v, k)} />
        <WheelPad label="Hautes lumières" value={w.gain} onChange={(v, k) => set('gain', v, k)} />
      </div>
      <p className="hint">Astuce ciné : ombres vers le bleu-vert, hautes lumières vers l'orange.</p>
    </Section>
  );
}

// ---------- Courbes ----------

function CurvesSection({ clip: c, ids }: { clip: Clip; ids: string[] }) {
  const [ch, setCh] = useState<'master' | 'r' | 'g' | 'b'>('master');
  const pts = c.color.curves[ch];
  const [drag, setDrag] = useState<number | null>(null);
  const [key] = useState(() => 'curve-' + Math.random());
  const svg = useRef<SVGSVGElement>(null);
  const S = 200;
  const lut = useMemo(() => curveLut(pts), [pts]);
  const set = (np: [number, number][], k = key) => updateClips(ids, (x) => { x.color.curves[ch] = np; x.filterName = null; }, k);
  const at = (e: React.PointerEvent): [number, number] => {
    const r = svg.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))];
  };
  const colors = { master: '#ffffff', r: '#ff5b5b', g: '#4ade80', b: '#60a5fa' };
  const changed = Object.values(c.color.curves).some((p) => p.length !== 2 || p[0][1] !== 0 || p[1][1] !== 1);
  return (
    <Section title="Courbes" defaultOpen={changed}
      right={changed ? <button className="icon-btn tiny" title="Réinitialiser" onClick={() => updateClips(ids, (x) => void (x.color.curves = { master: [[0, 0], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] }))}><RotateCcw size={11} /></button> : null}>
      <Segmented value={ch} options={[{ value: 'master', label: 'Lum.' }, { value: 'r', label: 'R' }, { value: 'g', label: 'V' }, { value: 'b', label: 'B' }]} onChange={setCh} />
      <svg
        ref={svg}
        className="curves"
        viewBox={`0 0 ${S} ${S}`}
        onPointerDown={(e) => {
          if (e.target !== svg.current && (e.target as Element).tagName !== 'path') return;
          const [x, y] = at(e);
          const np = [...pts, [x, y] as [number, number]].sort((a, b) => a[0] - b[0]);
          set(np);
          setDrag(np.findIndex((q) => q[0] === x));
          svg.current!.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (drag === null) return;
          const [x, y] = at(e);
          const np = pts.map((q, i) => (i === drag ? ([i === 0 ? 0 : i === pts.length - 1 ? 1 : x, y] as [number, number]) : q));
          set(np);
        }}
        onPointerUp={() => { setDrag(null); endMerge(); }}
      >
        <path d={`M0 ${S / 2} H${S} M${S / 2} 0 V${S} M0 ${S} L${S} 0`} className="curves-grid" />
        <path d={'M' + Array.from(lut, (v, i) => `${(i / 255) * S} ${S - (v / 255) * S}`).join(' L')} className="curves-line" style={{ stroke: colors[ch] }} />
        {pts.map((q, i) => (
          <circle key={i} cx={q[0] * S} cy={S - q[1] * S} r={5} className="curves-pt"
            onPointerDown={(e) => { e.stopPropagation(); svg.current!.setPointerCapture(e.pointerId); setDrag(i); }}
            onDoubleClick={() => i > 0 && i < pts.length - 1 && set(pts.filter((_, k) => k !== i), key + 'd')} />
        ))}
      </svg>
      <p className="hint">Clique sur la courbe pour ajouter un point, glisse pour l'ajuster, double-clic pour le retirer. Une courbe en « S » donne du contraste.</p>
    </Section>
  );
}

// ---------- Harmonisation des couleurs entre plans ----------

function MatchSection({ clip: c, ids, project }: { clip: Clip; ids: string[]; project: Project }) {
  const refs = project.clips.filter((x) => x.id !== c.id && (x.type === 'video' || x.type === 'image'));
  const [ref, setRef] = useState(refs[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  if (c.type !== 'video' && c.type !== 'image') return null;
  return (
    <Section title="Harmoniser avec un autre plan" defaultOpen={!!c.color.match}>
      <Row label="Plan de référence">
        <Select value={ref} options={refs.map((x) => ({ value: x.id, label: `${x.name} (${fmtTime(x.start)})` }))} onChange={setRef} />
      </Row>
      <button className="btn ghost full" disabled={!ref || busy} onClick={async () => { setBusy(true); try { await matchColor(ids, ref); } finally { setBusy(false); } }}>
        {busy ? 'Analyse…' : 'Copier les couleurs de ce plan'}
      </button>
      {c.color.match && <button className="btn ghost full" onClick={() => updateClips(ids, (x) => void (x.color.match = null))}>Retirer l'harmonisation</button>}
      <p className="hint">Pratique quand deux caméras (ou deux moments de la journée) n'ont pas les mêmes couleurs.</p>
    </Section>
  );
}

// ---------- Outils IA d'image ----------

function AiVisionSection({ clip: c, ids, project }: { clip: Clip; ids: string[]; project: Project }) {
  const seg = c.segment;
  const setSeg = (patch: Partial<Clip['segment']>, key?: string) => updateClips(ids, (x) => void (x.segment = { ...x.segment, ...patch }), key);
  const followers = project.clips.filter((x) => x.id !== c.id && x.type !== 'audio' && x.type !== 'adjust' && x.start < c.start + c.duration && x.start + x.duration > c.start);
  const [follower, setFollower] = useState(followers[0]?.id ?? '');
  const [strength, setStrength] = useState(1);
  return (
    <Section title="Outils IA" defaultOpen={seg.enabled || !!c.motion}>
      <Row label="Détourer la personne (sans fond vert)"><Toggle checked={seg.enabled} onChange={(v) => setSeg({ enabled: v })} /></Row>
      {seg.enabled && (
        <>
          <Slider label="Seuil" value={seg.threshold} min={0.1} max={0.9} defaultValue={0.5} onChange={(v, k) => setSeg({ threshold: v }, k)} />
          <Slider label="Douceur des bords" value={seg.feather} min={0.01} max={0.5} defaultValue={0.15} onChange={(v, k) => setSeg({ feather: v }, k)} />
          <p className="hint">Mets un autre fond (image, vidéo, couleur) sur la piste du dessous.</p>
        </>
      )}
      {c.type === 'video' && (
        <>
          <Slider label="Force de stabilisation" value={strength} min={0.2} max={3} step={0.1} onChange={(v) => setStrength(v)} />
          <button className="btn ghost full" onClick={() => runJob('Stabilisation', (pr) => stabilizeClip(c.id, strength, pr))}>
            {c.motion ? 'Restabiliser' : 'Stabiliser la vidéo'}
          </button>
          {c.motion && <button className="btn ghost full" onClick={() => removeStabilization(c.id)}>Retirer la stabilisation</button>}
          <button className="btn ghost full" onClick={() => runJob('Recadrage automatique', (pr) => autoReframe(c.id, pr))}>
            Recadrer automatiquement sur le visage
          </button>
          <Row label="Faire suivre">
            <Select value={follower} options={followers.length ? followers.map((x) => ({ value: x.id, label: x.name })) : [{ value: '', label: 'Aucun texte / sticker au-dessus' }]} onChange={setFollower} />
          </Row>
          <button className="btn ghost full" disabled={!follower} onClick={() => useEditor.setState({ trackPick: { clipId: c.id, followerId: follower } })}>
            Choisir l'objet à suivre dans l'aperçu
          </button>
          <p className="hint">Suivi : place le curseur au début du mouvement, clique sur le bouton puis sur l'objet dans l'aperçu. Le texte ou sticker choisi le suivra.</p>
        </>
      )}
    </Section>
  );
}
