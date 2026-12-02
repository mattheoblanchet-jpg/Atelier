// Panneau de réglages du clip sélectionné (ou du projet si rien n'est sélectionné).

import { useState } from 'react';
import { Bold, FlipHorizontal, FlipVertical, Italic, Pipette, Trash2, Upload } from 'lucide-react';
import type { AnimProp, Clip, ColorParams, EffectParams, Project, TextStyle } from '../types';
import { update, useEditor } from '../state/store';
import {
  applyFilter, clearKeyframes, detachAudio, setAnimProp, setDuration, setSpeed, setTransition, toggleKeyframe, updateClips,
} from '../state/actions';
import { clipEnd, getProp, keyframeAt } from '../engine/timeline';
import { ColorInput, Row, Section, Segmented, Select, Slider, Toggle } from './controls';
import { ANIMS, FILTERS, TRANSITIONS } from './presets';
import { FONTS } from '../engine/text';
import { RATIOS } from '../state/defaults';
import { importFiles, pickFiles } from '../persist/session';

type Tab = 'video' | 'text' | 'color' | 'effects' | 'anim' | 'audio';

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
  if (c.type !== 'audio' && c.type !== 'adjust') tabs.push({ id: 'video', label: c.type === 'text' ? 'Position' : 'Image' });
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
  prop: AnimProp;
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
        <p className="hint">Astuce : dans l'aperçu, glisse pour déplacer et utilise la molette pour zoomer. Le losange ◆ crée une image clé pour animer.</p>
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
    <Slider label={label} value={col[k] as number} min={min} max={max} step={step} defaultValue={0} onChange={(v, key) => setColor({ [k]: v }, key)} />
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
  const setFx = (patch: Partial<EffectParams>, key?: string) => updateClips(ids, (x) => void Object.assign(x.effects, patch), key);
  const setChroma = (patch: Partial<Clip['chroma']>, key?: string) => updateClips(ids, (x) => void Object.assign(x.chroma, patch), key);
  const hasDropper = 'EyeDropper' in window;
  return (
    <>
      <Section title="Effets">
        <Slider label="Flou" value={c.effects.blur} min={0} max={1} defaultValue={0} format={pct} onChange={(v, k) => setFx({ blur: v }, k)} />
        <Slider label="Netteté" value={c.effects.sharpen} min={0} max={1} defaultValue={0} format={pct} onChange={(v, k) => setFx({ sharpen: v }, k)} />
        <Slider label="Vignette" value={c.effects.vignette} min={0} max={1} defaultValue={0} format={pct} onChange={(v, k) => setFx({ vignette: v }, k)} />
        <Slider label="Grain de film" value={c.effects.grain} min={0} max={1} defaultValue={0} format={pct} onChange={(v, k) => setFx({ grain: v }, k)} />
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

function AnimPanel({ clip: c, ids }: { clip: Clip; ids: string[] }) {
  const upd = (fn: (x: Clip) => void, key?: string) => updateClips(ids, fn, key);
  const props = (Object.keys(c.keyframes) as AnimProp[]).filter((k) => c.keyframes[k]?.length);
  const names: Record<AnimProp, string> = { x: 'Position X', y: 'Position Y', scale: 'Échelle', rotation: 'Rotation', opacity: 'Opacité', volume: 'Volume' };
  return (
    <>
      <Section title="Transition (depuis le clip précédent)">
        <div className="trans-grid">
          <button className={`trans ${!c.transition ? 'active' : ''}`} onClick={() => setTransition(ids, 'none')}>
            <span className="trans-icon">∅</span>
            <span>Aucune</span>
          </button>
          {TRANSITIONS.map((t) => (
            <button key={t.id} className={`trans ${c.transition?.type === t.id ? 'active' : ''}`} onClick={() => setTransition(ids, t.id, c.transition?.duration ?? 0.6)}>
              <span className="trans-icon">{t.icon}</span>
              <span>{t.name}</span>
            </button>
          ))}
        </div>
        {c.transition && (
          <Slider label="Durée" value={c.transition.duration} min={0.1} max={3} step={0.05} format={(v) => `${v.toFixed(2)} s`}
            onChange={(v, k) => upd((x) => void (x.transition && (x.transition.duration = v)), k)} />
        )}
        <p className="hint">La transition se joue entre ce clip et celui qui le précède, s'ils sont collés sur la même piste.</p>
      </Section>
      {c.type !== 'audio' && (
        <>
          <Section title="Animation d'entrée">
            <Row label="Type"><Select value={c.anim.inType} options={ANIMS.map((a) => ({ value: a.id, label: a.name }))} onChange={(v) => upd((x) => void (x.anim.inType = v))} /></Row>
            {c.anim.inType !== 'none' && <Slider label="Durée" value={c.anim.inDuration} min={0.1} max={3} step={0.05} format={(v) => `${v.toFixed(2)} s`} onChange={(v, k) => upd((x) => void (x.anim.inDuration = v), k)} />}
          </Section>
          <Section title="Animation de sortie">
            <Row label="Type"><Select value={c.anim.outType} options={ANIMS.map((a) => ({ value: a.id, label: a.name }))} onChange={(v) => upd((x) => void (x.anim.outType = v))} /></Row>
            {c.anim.outType !== 'none' && <Slider label="Durée" value={c.anim.outDuration} min={0.1} max={3} step={0.05} format={(v) => `${v.toFixed(2)} s`} onChange={(v, k) => upd((x) => void (x.anim.outDuration = v), k)} />}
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
        <AnimSlider clip={c} ids={ids} prop="volume" label="Volume" min={0} max={2} def={1} format={(v) => (v <= 0.0001 ? '-∞ dB' : `${(20 * Math.log10(v)).toFixed(1)} dB`)} />
        <Row label="Muet"><Toggle checked={c.muted} onChange={(v) => upd((x) => void (x.muted = v))} /></Row>
        <Slider label="Fondu d'entrée" value={c.fadeIn} min={0} max={Math.min(10, c.duration)} step={0.05} defaultValue={0} format={(v) => `${v.toFixed(2)} s`} onChange={(v, k) => upd((x) => void (x.fadeIn = v), k)} />
        <Slider label="Fondu de sortie" value={c.fadeOut} min={0} max={Math.min(10, c.duration)} step={0.05} defaultValue={0} format={(v) => `${v.toFixed(2)} s`} onChange={(v, k) => upd((x) => void (x.fadeOut = v), k)} />
        {c.type === 'video' && (
          <button className="btn ghost full" onClick={() => detachAudio(c.id)}>
            Détacher le son sur une piste audio
          </button>
        )}
      </Section>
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
          <select className="select" value={t.fontFamily} onChange={(e) => set({ fontFamily: e.target.value })} style={{ fontFamily: t.fontFamily }}>
            {FONTS.map((f) => (
              <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>
            ))}
          </select>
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
        <Section title="Raccourcis clavier">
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
