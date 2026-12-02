// Petits composants d'interface réutilisables.

import { useState, type ReactNode } from 'react';
import { ChevronRight, Diamond, RotateCcw } from 'lucide-react';
import { endMerge } from '../state/store';

let sliderSeq = 0;

export function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number, mergeKey: string) => void;
  format?: (v: number) => string;
  defaultValue?: number;
  keyframe?: { active: boolean; has: boolean; onToggle: () => void };
}) {
  const { label, value, min, max, step = 0.01, onChange, format, defaultValue, keyframe } = props;
  const [key] = useState(() => `slider-${++sliderSeq}`);
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="ctl">
      <div className="ctl-head">
        <span className="ctl-label">{label}</span>
        <span className="ctl-actions">
          {defaultValue !== undefined && Math.abs(value - defaultValue) > 1e-6 && (
            <button className="icon-btn tiny" title="Réinitialiser" onClick={() => onChange(defaultValue, key + '-reset')}>
              <RotateCcw size={11} />
            </button>
          )}
          <input
            className="ctl-num"
            type="number"
            value={Number(value.toFixed(3))}
            step={step}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              if (!isNaN(v)) onChange(v, key);
            }}
            onBlur={endMerge}
          />
          {format && <span className="ctl-unit">{format(value)}</span>}
          {keyframe && (
            <button
              className={`kf-btn ${keyframe.active ? 'on' : ''} ${keyframe.has ? 'has' : ''}`}
              title={keyframe.active ? "Supprimer l'image clé" : 'Ajouter une image clé ici (animation)'}
              onClick={keyframe.onToggle}
            >
              <Diamond size={12} />
            </button>
          )}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--pct': `${Math.min(100, Math.max(0, pct))}%` } as React.CSSProperties}
        onChange={(e) => onChange(parseFloat(e.target.value), key)}
        onPointerUp={endMerge}
        onDoubleClick={() => defaultValue !== undefined && onChange(defaultValue, key + '-reset')}
      />
    </div>
  );
}

export function Section(props: { title: string; children: ReactNode; defaultOpen?: boolean; right?: ReactNode }) {
  const [open, setOpen] = useState(props.defaultOpen ?? true);
  return (
    <div className={`section ${open ? 'open' : ''}`}>
      <div className="section-head" onClick={() => setOpen(!open)}>
        <ChevronRight size={14} className="chev" />
        <span>{props.title}</span>
        <span className="section-right" onClick={(e) => e.stopPropagation()}>
          {props.right}
        </span>
      </div>
      {open && <div className="section-body">{props.children}</div>}
    </div>
  );
}

export function Row(props: { label: string; children: ReactNode }) {
  return (
    <div className="row">
      <span className="ctl-label">{props.label}</span>
      <div className="row-ctl">{props.children}</div>
    </div>
  );
}

export function Toggle(props: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      <span className="toggle-track">
        <span className="toggle-thumb" />
      </span>
      {props.label && <span>{props.label}</span>}
    </label>
  );
}

export function ColorInput(props: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="color-input">
      <input type="color" value={props.value} onChange={(e) => props.onChange(e.target.value)} onBlur={endMerge} />
      <span className="swatch" style={{ background: props.value }} />
      <span className="hex">{props.value.toUpperCase()}</span>
    </label>
  );
}

export function Select<T extends string>(props: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <select className="select" value={props.value} onChange={(e) => props.onChange(e.target.value as T)}>
      {props.options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Segmented<T extends string>(props: {
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented">
      {props.options.map((o) => (
        <button
          key={o.value}
          title={o.title}
          className={o.value === props.value ? 'active' : ''}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
