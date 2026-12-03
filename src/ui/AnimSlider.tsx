// Réglage animable : curseur + bouton d'image clé (losange) à l'instant courant.

import type { AnimProp, Clip } from '../types';
import { useEditor } from '../state/store';
import { setAnimProp, toggleKeyframe } from '../state/actions';
import { clipEnd, getProp, keyframeAt } from '../engine/timeline';
import { Slider } from './controls';


export function AnimSlider(props: {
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

