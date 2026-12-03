// Studio son : fabriquer un bruitage (synthé), enregistrer et transformer un son, composer un rythme.

import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioWaveform, Dices, Drum, Library, Mic, Pause, Play, Plus, Save, Shuffle, Square, Upload, X } from 'lucide-react';
import { useEditor, toast, type StudioSource, type StudioTab } from '../state/store';
import { DEFAULT_SYNTH, SYNTH_PRESETS, SYNTH_RANGES, WAVES, mutateSynth, randomSynth, renderSynth, type SynthParams } from '../media/synth';
import { BEAT_INSTRUMENTS, BEAT_KITS, BEAT_PRESETS, beatStepDuration, renderBeat, type BeatPattern } from '../media/beatbox';
import { DEFAULT_EDIT, VOICE_EFFECTS, renderEdit, type EditOps } from '../media/soundEdit';
import { audioCtx, decodeBlob, drawWave, playBuffer, stopPreview, fmtDur } from '../media/audioUtil';
import { SFX, SFX_BY_ID, renderSfx } from '../media/sfx';
import { encodeWav } from '../export/exporter';
import { addSoundBlob, getMySound, saveMySound, useMySounds, refreshMySounds, type MySoundKind } from '../persist/sounds';
import { loadFile } from '../persist/db';

export function SoundStudio() {
  const studio = useEditor((s) => s.studio)!;
  const close = () => {
    stopPreview();
    useEditor.setState({ studio: null });
  };
  const setTab = (tab: StudioTab) => useEditor.setState({ studio: { tab } });
  useEffect(() => {
    refreshMySounds();
    return () => stopPreview();
  }, []);
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal studio">
        <div className="modal-head">
          <h3>Studio son</h3>
          <div className="segmented studio-tabs">
            <button className={studio.tab === 'synth' ? 'active' : ''} onClick={() => setTab('synth')}><AudioWaveform size={14} /> Fabriquer un bruitage</button>
            <button className={studio.tab === 'edit' ? 'active' : ''} onClick={() => setTab('edit')}><Mic size={14} /> Enregistrer et transformer</button>
            <button className={studio.tab === 'beat' ? 'active' : ''} onClick={() => setTab('beat')}><Drum size={14} /> Boîte à rythmes</button>
          </div>
          <button className="icon-btn" onClick={close} title="Fermer"><X size={18} /></button>
        </div>
        <div className="modal-body studio-body">
          {studio.tab === 'synth' && <SynthPanel />}
          {studio.tab === 'edit' && <EditPanel source={studio.source} />}
          {studio.tab === 'beat' && <BeatPanel />}
        </div>
      </div>
    </div>
  );
}

// ---------- Commun ----------

function Wave({ buf, sel, head, onSelect, height = 110 }: { buf: AudioBuffer | null; sel?: [number, number] | null; head?: number | null; onSelect?: (s: [number, number]) => void; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drag = useRef<number | null>(null);
  useEffect(() => {
    if (ref.current) drawWave(ref.current, buf, { sel, head });
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => drawWave(el, buf, { sel, head }));
    ro.observe(el);
    return () => ro.disconnect();
  });
  const at = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  };
  return (
    <canvas
      ref={ref}
      className={`studio-wave ${onSelect ? 'selectable' : ''}`}
      style={{ height }}
      onPointerDown={(e) => {
        if (!onSelect) return;
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        drag.current = at(e);
        onSelect([drag.current, drag.current]);
      }}
      onPointerMove={(e) => {
        if (drag.current === null || !onSelect) return;
        const x = at(e);
        onSelect([Math.min(drag.current, x), Math.max(drag.current, x)]);
      }}
      onPointerUp={(e) => {
        if (drag.current === null || !onSelect) return;
        const x = at(e);
        // Simple clic : tout sélectionner.
        if (Math.abs(x - drag.current) < 0.005) onSelect([0, 1]);
        drag.current = null;
      }}
    />
  );
}

/** Tête de lecture animée pendant l'écoute. */
function usePlayhead() {
  const [head, setHead] = useState<number | null>(null);
  const raf = useRef(0);
  const play = (buf: AudioBuffer, loop = false, from = 0, to = 1) => {
    cancelAnimationFrame(raf.current);
    const h = playBuffer(buf, { loop, onEnd: () => setHead(null) });
    const dur = buf.duration;
    const tick = () => {
      const t = (h.ctx.currentTime - h.startedAt) / dur;
      if (!loop && t > 1) {
        setHead(null);
        return;
      }
      setHead(from + (loop ? t % 1 : t) * (to - from));
      raf.current = requestAnimationFrame(tick);
    };
    tick();
  };
  const stop = () => {
    cancelAnimationFrame(raf.current);
    stopPreview();
    setHead(null);
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return { head, play, stop, playing: head !== null };
}

function OutputBar({ name, setName, getBuffer, kind, recipe }: { name: string; setName: (s: string) => void; getBuffer: () => Promise<AudioBuffer | null>; kind: MySoundKind; recipe?: unknown }) {
  const [busy, setBusy] = useState(false);
  const run = async (fn: (b: AudioBuffer) => Promise<unknown>) => {
    setBusy(true);
    try {
      const b = await getBuffer();
      if (!b) return toast("Il n'y a encore aucun son.", 'error');
      await fn(b);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="studio-out">
      <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom du son" />
      <button className="btn ghost" disabled={busy} onClick={() => run((b) => saveMySound({ name: name || 'Mon son', kind, duration: b.duration, blob: encodeWav(b), recipe }))}>
        <Save size={15} /> Ranger dans Mes sons
      </button>
      <button className="btn primary" disabled={busy} onClick={() => run(async (b) => {
        await addSoundBlob(encodeWav(b), name || 'Mon son');
        toast('Son ajouté à la timeline, au curseur.');
      })}>
        <Plus size={15} /> Ajouter à la timeline
      </button>
    </div>
  );
}

function Knob({ label, value, min, max, step, onChange, display, help }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; display: string; help?: string }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <label className="st-slider" title={help}>
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} style={{ '--pct': `${pct}%` } as React.CSSProperties} onChange={(e) => onChange(parseFloat(e.target.value))} />
      <em>{display}</em>
    </label>
  );
}

// ---------- Synthé de bruitages ----------

const GROUPS = ['Enveloppe', 'Hauteur', 'Timbre', 'Filtres', 'Effets'] as const;

function SynthPanel() {
  const [p, setP] = useState<SynthParams>(() => SYNTH_PRESETS[0].make());
  const [name, setName] = useState('Mon bruitage');
  const [auto, setAuto] = useState(true);
  const ph = usePlayhead();
  const buf = useMemo(() => renderSynth(p), [p]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!auto) return;
    const t = setTimeout(() => ph.play(buf), 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buf]);
  const set = (k: keyof SynthParams, v: number) => setP({ ...p, [k]: v });
  return (
    <div className="synth">
      <div className="synth-presets">
        <h4 className="pane-title">Point de départ</h4>
        <p className="hint">Chaque clic invente un nouveau son de ce type.</p>
        <div className="preset-grid">
          {SYNTH_PRESETS.map((pr) => (
            <button key={pr.id} className="btn ghost small" onClick={() => { setP(pr.make()); setName(pr.name); }}>{pr.name}</button>
          ))}
        </div>
        <div className="preset-grid">
          <button className="btn small" onClick={() => { setP(randomSynth()); setName('Son aléatoire'); }}><Dices size={14} /> Au hasard</button>
          <button className="btn small" onClick={() => setP(mutateSynth(p))}><Shuffle size={14} /> Varier un peu</button>
          <button className="btn ghost small" onClick={() => setP({ ...DEFAULT_SYNTH })}>Réinitialiser</button>
        </div>
      </div>
      <div className="synth-main">
        <div className="synth-wave-row">
          <button className="play-btn" title="Écouter" onClick={() => (ph.playing ? ph.stop() : ph.play(buf))}>
            {ph.playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
          </button>
          <div className="grow">
            <Wave buf={buf} head={ph.head} height={90} />
          </div>
        </div>
        <div className="synth-wave-opts">
          <div className="segmented wrap">
            {WAVES.map((w) => (
              <button key={w.id} className={p.wave === w.id ? 'active' : ''} onClick={() => setP({ ...p, wave: w.id })}>{w.label}</button>
            ))}
          </div>
          <label className="check"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Écouter à chaque réglage</label>
          <span className="muted">{fmtDur(buf.duration)}</span>
        </div>
        <div className="synth-groups">
          {GROUPS.map((g) => (
            <fieldset key={g} className="synth-group">
              <legend>{g}</legend>
              {(Object.entries(SYNTH_RANGES) as [keyof SynthParams, NonNullable<(typeof SYNTH_RANGES)[keyof SynthParams]>][])
                .filter(([, r]) => r.group === g)
                .map(([k, r]) => {
                  const v = p[k] as number;
                  if (r.log) {
                    return (
                      <Knob key={k} label={r.label} help={r.help} min={Math.log(r.min)} max={Math.log(r.max)} step={0.005} value={Math.log(v)} onChange={(x) => set(k, Math.exp(x))} display={`${Math.round(v)} ${r.unit ?? ''}`} />
                    );
                  }
                  return <Knob key={k} label={r.label} help={r.help} min={r.min} max={r.max} step={r.step} value={v} onChange={(x) => set(k, x)} display={`${Math.abs(v) < 10 ? v.toFixed(2) : v.toFixed(0)}${r.unit ? ' ' + r.unit : ''}`} />;
                })}
            </fieldset>
          ))}
        </div>
        <OutputBar name={name} setName={setName} getBuffer={async () => buf} kind="synth" recipe={p} />
      </div>
    </div>
  );
}

// ---------- Enregistrer et transformer ----------

function EditPanel({ source }: { source?: StudioSource }) {
  const [src, setSrc] = useState<AudioBuffer | null>(null);
  const [name, setName] = useState('Mon son');
  const [ops, setOps] = useState<EditOps>({ ...DEFAULT_EDIT });
  const [result, setResult] = useState<AudioBuffer | null>(null);
  const [rec, setRec] = useState<{ r: MediaRecorder; t0: number } | null>(null);
  const [secs, setSecs] = useState(0);
  const [level, setLevel] = useState(0);
  const [pickLib, setPickLib] = useState(false);
  const srcHead = usePlayhead();
  const resHead = usePlayhead();
  const mine = useMySounds((s) => s.list);
  const assets = useEditor((s) => s.project.assets).filter((a) => a.kind === 'audio' || (a.kind === 'video' && a.hasAudio));

  const load = (b: AudioBuffer, n: string) => {
    setSrc(b);
    setName(n);
    setOps({ ...DEFAULT_EDIT });
  };

  useEffect(() => {
    if (!source) return;
    (async () => {
      try {
        if (source.kind === 'sfx') {
          const def = SFX_BY_ID.get(source.id);
          if (def) load(await renderSfx(def, source.seed), def.name);
        } else if (source.kind === 'mine') {
          const s = await getMySound(source.id);
          if (s) load(await decodeBlob(s.blob), s.name);
        } else {
          const { file } = await loadFile(source.assetId);
          if (file) load(await decodeBlob(file), file.name.replace(/\.[^.]+$/, ''));
        }
      } catch {
        toast('Impossible d’ouvrir ce son.', 'error');
      }
    })();
  }, [source]);

  // Recalcul du résultat à chaque réglage.
  useEffect(() => {
    if (!src) return;
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const r = await renderEdit(src, ops);
        if (alive) setResult(r);
      } catch (e) {
        console.warn(e);
      }
    }, 200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [src, ops]);

  const startRec = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
      const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      const ctx = audioCtx();
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      const node = ctx.createMediaStreamSource(stream);
      node.connect(an);
      const data = new Float32Array(an.fftSize);
      const t0 = Date.now();
      const iv = window.setInterval(() => {
        an.getFloatTimeDomainData(data);
        let m = 0;
        for (const v of data) m = Math.max(m, Math.abs(v));
        setLevel(m);
        setSecs((Date.now() - t0) / 1000);
      }, 60);
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = async () => {
        clearInterval(iv);
        node.disconnect();
        stream.getTracks().forEach((t) => t.stop());
        setLevel(0);
        try {
          const b = await decodeBlob(new Blob(chunks, { type: r.mimeType || 'audio/webm' }));
          load(b, `Enregistrement ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`);
        } catch {
          toast("L'enregistrement n'a pas pu être lu.", 'error');
        }
      };
      r.start(200);
      setRec({ r, t0 });
      setSecs(0);
    } catch {
      toast("Impossible d'accéder au micro. Vérifie l'autorisation dans ton navigateur.", 'error');
    }
  };
  const stopRec = () => {
    rec?.r.stop();
    setRec(null);
  };

  const importFile = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'audio/*,video/*';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      try {
        load(await decodeBlob(f), f.name.replace(/\.[^.]+$/, ''));
      } catch {
        toast('Format audio non reconnu.', 'error');
      }
    };
    input.click();
  };

  const set = <K extends keyof EditOps>(k: K, v: EditOps[K]) => setOps({ ...ops, [k]: v });
  const selDur = src ? (ops.end - ops.start) * src.duration : 0;

  return (
    <div className="editor">
      <div className="editor-sources">
        {rec ? (
          <button className="btn danger" onClick={stopRec}>
            <span className="rec-dot" /> Arrêter · {fmtDur(secs)}
            <span className="rec-level"><span style={{ width: `${Math.min(100, level * 140)}%` }} /></span>
          </button>
        ) : (
          <button className="btn primary" onClick={startRec}><Mic size={15} /> Enregistrer au micro</button>
        )}
        <button className="btn ghost" onClick={importFile}><Upload size={15} /> Importer un fichier</button>
        <button className="btn ghost" onClick={() => setPickLib(!pickLib)}><Library size={15} /> Partir d'un bruitage</button>
        {mine.length > 0 && (
          <select className="select" value="" onChange={async (e) => {
            const s = await getMySound(e.target.value);
            if (s) load(await decodeBlob(s.blob), s.name);
          }}>
            <option value="">Mes sons…</option>
            {mine.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        )}
        {assets.length > 0 && (
          <select className="select" value="" onChange={async (e) => {
            const { file } = await loadFile(e.target.value);
            if (file) {
              try {
                load(await decodeBlob(file), file.name.replace(/\.[^.]+$/, ''));
              } catch {
                toast('Impossible de lire le son de ce fichier.', 'error');
              }
            }
          }}>
            <option value="">Son du projet…</option>
            {assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        )}
      </div>
      {pickLib && (
        <select className="select full-w" size={8} onChange={async (e) => {
          const def = SFX_BY_ID.get(e.target.value);
          if (def) {
            load(await renderSfx(def), def.name);
            setPickLib(false);
          }
        }}>
          {SFX.map((s) => <option key={s.id} value={s.id}>{s.cat} — {s.name}</option>)}
        </select>
      )}
      {!src ? (
        <div className="empty studio-empty">
          <Mic size={32} />
          <p>Enregistre ta voix ou un bruit (claquement, objet, cri…), importe un fichier, ou pars d’un bruitage de la bibliothèque.</p>
          <p className="muted">Ensuite : coupe le morceau voulu, change la hauteur, ajoute un effet (robot, monstre, radio, grotte…).</p>
        </div>
      ) : (
        <>
          <div className="editor-wave">
            <div className="editor-wave-head">
              <strong>Original</strong>
              <span className="muted">Glisse sur le son pour garder un morceau · {fmtDur(selDur)}</span>
              <button className="icon-btn" title="Écouter le morceau gardé" onClick={() => {
                if (srcHead.playing) return srcHead.stop();
                const a = Math.floor(ops.start * src.length);
                const b = Math.max(a + 1, Math.floor(ops.end * src.length));
                const part = new AudioBuffer({ numberOfChannels: src.numberOfChannels, length: b - a, sampleRate: src.sampleRate });
                for (let c = 0; c < src.numberOfChannels; c++) part.getChannelData(c).set(src.getChannelData(c).subarray(a, b));
                srcHead.play(part, false, ops.start, ops.end);
              }}>
                {srcHead.playing ? <Square size={14} /> : <Play size={14} />}
              </button>
            </div>
            <Wave buf={src} sel={[ops.start, ops.end]} head={srcHead.head} onSelect={([a, b]) => setOps({ ...ops, start: a, end: b })} />
          </div>
          <div className="editor-controls">
            <fieldset className="synth-group">
              <legend>Réglages</legend>
              <Knob label="Volume" min={0} max={2} step={0.01} value={ops.gain} onChange={(v) => set('gain', v)} display={`${Math.round(ops.gain * 100)} %`} />
              <Knob label="Fondu au début" min={0} max={3} step={0.01} value={ops.fadeIn} onChange={(v) => set('fadeIn', v)} display={`${ops.fadeIn.toFixed(2)} s`} />
              <Knob label="Fondu à la fin" min={0} max={3} step={0.01} value={ops.fadeOut} onChange={(v) => set('fadeOut', v)} display={`${ops.fadeOut.toFixed(2)} s`} />
              <Knob label="Hauteur" min={-12} max={12} step={0.5} value={ops.pitch} onChange={(v) => set('pitch', v)} display={`${ops.pitch > 0 ? '+' : ''}${ops.pitch} demi-tons`} />
              <label className="check"><input type="checkbox" checked={ops.keepDuration} onChange={(e) => set('keepDuration', e.target.checked)} /> Garder la durée (sinon : effet accéléré / ralenti)</label>
              <Knob label="Vitesse" min={0.25} max={3} step={0.05} value={ops.speed} onChange={(v) => set('speed', v)} display={`×${ops.speed.toFixed(2)}`} />
              <Knob label="Répéter" min={1} max={8} step={1} value={ops.repeat} onChange={(v) => set('repeat', v)} display={`${ops.repeat} fois`} />
              <label className="check"><input type="checkbox" checked={ops.reverse} onChange={(e) => set('reverse', e.target.checked)} /> À l’envers</label>
              <label className="check"><input type="checkbox" checked={ops.normalize} onChange={(e) => set('normalize', e.target.checked)} /> Volume optimisé</label>
            </fieldset>
            <fieldset className="synth-group">
              <legend>Effet</legend>
              <div className="fx-chips">
                {VOICE_EFFECTS.map((f) => (
                  <button key={f.id} className={`chip ${ops.effect === f.id ? 'active' : ''}`} onClick={() => set('effect', f.id)}>{f.label}</button>
                ))}
              </div>
              {ops.effect !== 'none' && <Knob label="Intensité" min={0} max={1} step={0.01} value={ops.amount} onChange={(v) => set('amount', v)} display={`${Math.round(ops.amount * 100)} %`} />}
            </fieldset>
          </div>
          <div className="editor-wave">
            <div className="editor-wave-head">
              <strong>Résultat</strong>
              <span className="muted">{result ? fmtDur(result.duration) : '…'}</span>
              <button className="icon-btn" title="Écouter le résultat" disabled={!result} onClick={() => (resHead.playing ? resHead.stop() : result && resHead.play(result))}>
                {resHead.playing ? <Square size={14} /> : <Play size={14} />}
              </button>
            </div>
            <Wave buf={result} head={resHead.head} height={80} />
          </div>
          <OutputBar name={name} setName={setName} getBuffer={async () => result ?? (src ? renderEdit(src, ops) : null)} kind={source?.kind === 'sfx' ? 'edit' : 'recording'} />
        </>
      )}
    </div>
  );
}

// ---------- Boîte à rythmes ----------

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FR_NOTES: Record<string, string> = { C: 'Do', 'C#': 'Do#', D: 'Ré', 'D#': 'Ré#', E: 'Mi', F: 'Fa', 'F#': 'Fa#', G: 'Sol', 'G#': 'Sol#', A: 'La', 'A#': 'La#', B: 'Si' };
const BASS_CYCLE: (number | null)[] = [null, 0, 3, 5, 7, 10, 12];

function BeatPanel() {
  const [p, setP] = useState<BeatPattern>(() => BEAT_PRESETS[0].make());
  const [presetName, setPresetName] = useState(BEAT_PRESETS[0].name);
  const [bars, setBars] = useState(4);
  const [name, setName] = useState('');
  const [playing, setPlaying] = useState(false);
  const [stepNow, setStepNow] = useState(-1);
  const loop = useRef<{ startedAt: number; ctx: AudioContext; dur: number } | null>(null);
  const raf = useRef(0);

  const startLoop = async (pat: BeatPattern) => {
    const buf = await renderBeat(pat, 1, false);
    let offset = 0;
    if (loop.current) {
      const el = loop.current.ctx.currentTime - loop.current.startedAt;
      offset = (el % loop.current.dur) * (loop.current.dur > 0 ? buf.duration / loop.current.dur : 1);
    }
    const h = playBuffer(buf, { loop: true, offset: offset % buf.duration });
    loop.current = { startedAt: h.startedAt - offset, ctx: h.ctx, dur: buf.duration };
    cancelAnimationFrame(raf.current);
    const tick = () => {
      if (!loop.current) return;
      const el = (loop.current.ctx.currentTime - loop.current.startedAt) % loop.current.dur;
      setStepNow(Math.floor(el / beatStepDuration(pat)) % 16);
      raf.current = requestAnimationFrame(tick);
    };
    tick();
  };
  const stopLoop = () => {
    cancelAnimationFrame(raf.current);
    loop.current = null;
    stopPreview();
    setStepNow(-1);
    setPlaying(false);
  };
  useEffect(() => () => {
    cancelAnimationFrame(raf.current);
    loop.current = null;
  }, []);
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => startLoop(p), 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p, playing]);

  const cycle = (inst: keyof BeatPattern['rows'], i: number) => {
    const row = [...p.rows[inst]];
    row[i] = row[i] === 0 ? 1 : row[i] === 1 ? 0.55 : 0;
    setP({ ...p, rows: { ...p.rows, [inst]: row } });
  };
  const cycleBass = (i: number) => {
    const bass = [...p.bass];
    const idx = BASS_CYCLE.indexOf(bass[i] ?? null);
    bass[i] = BASS_CYCLE[(idx + 1) % BASS_CYCLE.length];
    setP({ ...p, bass });
  };
  const rootName = NOTE_NAMES[p.bassRoot % 12];
  const autoName = `Rythme ${presetName} ${p.bpm} BPM`;

  return (
    <div className="beat">
      <div className="beat-top">
        <button className="play-btn" title="Écouter en boucle" onClick={() => (playing ? stopLoop() : setPlaying(true))}>
          {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
        </button>
        <div className="chips-scroll">
          {BEAT_PRESETS.map((b) => (
            <button key={b.id} className={`chip ${presetName === b.name ? 'active' : ''}`} onClick={() => { setP(b.make()); setPresetName(b.name); }}>{b.name}</button>
          ))}
        </div>
      </div>
      <div className="beat-settings">
        <div className="segmented">
          {BEAT_KITS.map((kt) => (
            <button key={kt.id} className={p.kit === kt.id ? 'active' : ''} onClick={() => setP({ ...p, kit: kt.id })}>{kt.label}</button>
          ))}
        </div>
        <Knob label="Tempo" min={60} max={180} step={1} value={p.bpm} onChange={(v) => setP({ ...p, bpm: v })} display={`${p.bpm} BPM`} />
        <Knob label="Swing" min={0} max={0.6} step={0.01} value={p.swing} onChange={(v) => setP({ ...p, swing: v })} display={`${Math.round(p.swing * 100)} %`} />
      </div>
      <div className="beat-grid" style={{ '--steps': 16 } as React.CSSProperties}>
        {BEAT_INSTRUMENTS.map((inst) => (
          <div key={inst.id} className="beat-row">
            <span className="beat-label">{inst.label}</span>
            {p.rows[inst.id].map((v, i) => (
              <button
                key={i}
                className={`beat-cell ${v ? (v < 1 ? 'soft' : 'on') : ''} ${i % 4 === 0 ? 'beat-start' : ''} ${stepNow === i ? 'now' : ''}`}
                onClick={() => cycle(inst.id, i)}
                aria-label={`${inst.label} pas ${i + 1}`}
              />
            ))}
          </div>
        ))}
        <div className="beat-row bass">
          <span className="beat-label">
            Basse
            <select className="select tiny" value={p.bassRoot} onChange={(e) => setP({ ...p, bassRoot: Number(e.target.value) })} title="Tonalité">
              {NOTE_NAMES.map((n, i) => <option key={n} value={36 + i}>{FR_NOTES[n]}</option>)}
            </select>
          </span>
          {p.bass.map((n, i) => (
            <button key={i} className={`beat-cell ${n !== null ? 'on bass' : ''} ${i % 4 === 0 ? 'beat-start' : ''} ${stepNow === i ? 'now' : ''}`} onClick={() => cycleBass(i)} title="Clique pour changer de note">
              {n !== null ? FR_NOTES[NOTE_NAMES[(p.bassRoot + n) % 12]] : ''}
            </button>
          ))}
        </div>
      </div>
      <p className="hint">Clique une case : fort → doux → éteint. La basse joue des notes de la gamme de {FR_NOTES[rootName]}.</p>
      <div className="beat-settings">
        <Knob label="Volume de la basse" min={0} max={1} step={0.01} value={p.bassVolume} onChange={(v) => setP({ ...p, bassVolume: v })} display={`${Math.round(p.bassVolume * 100)} %`} />
        <Knob label="Longueur exportée" min={1} max={32} step={1} value={bars} onChange={setBars} display={`${bars} mesure${bars > 1 ? 's' : ''} · ${fmtDur((bars * 16 * beatStepDuration(p)))}`} />
      </div>
      <OutputBar name={name || autoName} setName={setName} getBuffer={() => renderBeat(p, bars, true)} kind="beat" recipe={p} />
    </div>
  );
}

