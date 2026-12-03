// Vidéos 360° (Insta360, GoPro Max…) : cadrage au doigt, à la souris ou en bougeant l'iPad,
// images clés de cadrage, enregistrement du cadrage pendant la lecture, petite planète.

import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { Circle, Diamond, Globe, Move, Smartphone, Square } from 'lucide-react';
import type { Clip } from '../types';
import { endMerge, toast, useEditor } from '../state/store';
import { clearVrKeyframes, setAnimProp, setVr, setVrKeyframe } from '../state/actions';
import { clipEnd, getProp } from '../engine/timeline';
import { setLiveView, unwrapNear, VR_PRESETS, VR_PROPS, type ViewParams } from '../engine/vr360';
import { player } from '../engine/player';
import { AnimSlider } from './AnimSlider';
import { Row, Section, Segmented, Slider, Toggle } from './controls';

export const useVr = create<{ rec: boolean; gyro: boolean; move: boolean }>(() => ({ rec: false, gyro: false, move: false }));

const deg = (v: number) => `${Math.round(v)}°`;

/** Cadrage actuel (images clés comprises) du clip à l'instant de la tête de lecture. */
export function currentView(c: Clip): ViewParams {
  const lt = Math.min(Math.max(useEditor.getState().time - c.start, 0), c.duration);
  return {
    yaw: getProp(c, 'vr.yaw', lt),
    pitch: getProp(c, 'vr.pitch', lt),
    roll: getProp(c, 'vr.roll', lt),
    fov: getProp(c, 'vr.fov', lt),
    planet: getProp(c, 'vr.planet', lt),
  };
}

const getClip = (id: string) => useEditor.getState().project.clips.find((c) => c.id === id);
const localTime = (c: Clip) => Math.min(Math.max(useEditor.getState().time - c.start, 0), c.duration);

// ---------- Vue en direct (enregistrement / gyroscope) ----------

const liveState = { clipId: '', view: null as ViewParams | null, lastT: -1, key: '' };

/** Applique un nouveau cadrage : en direct pendant l'enregistrement, sinon dans le projet (image clé à l'instant courant s'il y en a). */
export function applyView(c: Clip, v: Partial<ViewParams>, mergeKey: string) {
  if (useVr.getState().rec && liveState.clipId === c.id && liveState.view) {
    liveState.view = { ...liveState.view, ...v };
    setLiveView(c.id, liveState.view);
    player.invalidate();
    return;
  }
  const lt = localTime(c);
  for (const [k, val] of Object.entries(v)) setAnimProp([c.id], 'vr.' + k, val as number, { [c.id]: lt }, mergeKey);
}

export function startLiveFraming(c: Clip) {
  const s = useEditor.getState();
  if (s.time < c.start || s.time >= clipEnd(c) - 0.05) player.seek(c.start);
  liveState.clipId = c.id;
  liveState.view = currentView(c);
  liveState.lastT = localTime(c);
  liveState.key = 'vr-rec-' + Date.now();
  setLiveView(c.id, liveState.view);
  useVr.setState({ rec: true, move: false });
  setVrKeyframe(c.id, liveState.lastT, liveState.view, liveState.key);
  player.play();
  toast('⏺ Cadrage en direct : bouge la vue pendant la lecture. Pause pour arrêter.');
}

export function stopLiveFraming() {
  if (!useVr.getState().rec) return;
  const c = getClip(liveState.clipId);
  if (c && liveState.view) sampleLive(c, true);
  setLiveView(liveState.clipId, null);
  liveState.view = null;
  useVr.setState({ rec: false });
  if (useEditor.getState().playing) player.pause();
  endMerge();
  player.invalidate();
  toast('Cadrage enregistré. Un seul Annuler (Ctrl/Cmd+Z) le retire.');
}

/** Écrit une image clé de cadrage (environ 8 par seconde) en remplaçant l'ancien cadrage sur ce passage. */
function sampleLive(c: Clip, force = false) {
  const v = liveState.view;
  if (!v) return;
  const lt = localTime(c);
  if (!force && lt - liveState.lastT < 0.12) return;
  if (lt > liveState.lastT + 1e-3) clearVrKeyframes(c.id, liveState.lastT + 1e-3, lt + 1e-3, liveState.key);
  setVrKeyframe(c.id, lt, v, liveState.key);
  liveState.lastT = lt;
}

// ---------- Gyroscope (iPad / téléphone) ----------

let gyroHandler: ((e: DeviceOrientationEvent) => void) | null = null;

function deviceLook(e: DeviceOrientationEvent) {
  const r = Math.PI / 180;
  const a = (e.alpha ?? 0) * r;
  const b = (e.beta ?? 0) * r;
  const g = (e.gamma ?? 0) * r;
  // Direction du dos de l'appareil (là où « regarde » l'écran), dans le repère est / nord / haut.
  const fx = -(Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g));
  const fy = -(Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.sin(b) * Math.cos(g));
  const fz = -(Math.cos(b) * Math.cos(g));
  return { heading: Math.atan2(fx, fy) / r, pitch: Math.asin(Math.max(-1, Math.min(1, fz))) / r };
}

export async function startGyro(c: Clip) {
  const DOE = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
  if (!DOE) {
    toast("Cet appareil n'a pas de gyroscope accessible.");
    return;
  }
  if (typeof DOE.requestPermission === 'function') {
    try {
      if ((await DOE.requestPermission()) !== 'granted') {
        toast("Autorise l'accès aux mouvements de l'appareil pour cadrer en bougeant l'iPad.");
        return;
      }
    } catch {
      toast("Impossible d'activer le gyroscope (il faut ouvrir Atelier en https).");
      return;
    }
  }
  stopGyro();
  const id = c.id;
  let base: { heading: number; yaw: number } | null = null;
  let raf = 0;
  let pending: Partial<ViewParams> | null = null;
  gyroHandler = (e) => {
    if (e.alpha == null && e.beta == null) return;
    const cur = getClip(id);
    if (!cur?.vr) return;
    const look = deviceLook(e);
    if (!base) base = { heading: look.heading, yaw: currentView(cur).yaw };
    const prevYaw = liveState.view?.yaw ?? currentView(cur).yaw;
    pending = { yaw: unwrapNear(base.yaw + (look.heading - base.heading), prevYaw), pitch: Math.max(-90, Math.min(90, look.pitch)) };
    if (!raf) {
      raf = requestAnimationFrame(() => {
        raf = 0;
        const c2 = getClip(id);
        if (c2 && pending) applyView(c2, pending, 'vr-gyro');
      });
    }
  };
  window.addEventListener('deviceorientation', gyroHandler);
  useVr.setState({ gyro: true });
  toast("📱 Bouge l'iPad pour regarder autour. Touche à nouveau le bouton pour arrêter.");
}

export function stopGyro() {
  if (gyroHandler) window.removeEventListener('deviceorientation', gyroHandler);
  gyroHandler = null;
  if (useVr.getState().gyro) useVr.setState({ gyro: false });
  endMerge();
}

// ---------- Glisser dans l'aperçu ----------

export interface VrDrag {
  clipId: string;
  x0: number;
  y0: number;
  view: ViewParams;
  key: string;
  pinch?: { d0: number; a0: number };
}

export function vrDragStart(c: Clip, x: number, y: number): VrDrag {
  const view = useVr.getState().rec && liveState.view ? liveState.view : currentView(c);
  return { clipId: c.id, x0: x, y0: y, view, key: 'vr-drag-' + Date.now() };
}

/** Glisser : regarder autour (comme dans l'appli Insta360). */
export function vrDragMove(d: VrDrag, x: number, y: number, boxShort: number) {
  const c = getClip(d.clipId);
  if (!c) return;
  // Le doigt « accroche » l'image : un petit côté parcouru = le champ de vision.
  const k = Math.min(d.view.fov, 120) / Math.max(1, boxShort);
  const flip = d.view.pitch < -60 && d.view.planet > 0.5 ? -1 : 1;
  applyView(c, { yaw: d.view.yaw - (x - d.x0) * k * flip, pitch: Math.max(-90, Math.min(90, d.view.pitch + (y - d.y0) * k)) }, d.key);
}

/** Pincer : zoom (champ de vision) ; tourner à deux doigts : horizon. */
export function vrPinch(d: VrDrag, dist: number, angle: number) {
  const c = getClip(d.clipId);
  if (!c) return;
  if (!d.pinch) {
    d.pinch = { d0: dist, a0: angle };
    d.view = useVr.getState().rec && liveState.view ? liveState.view : currentView(c);
    return;
  }
  const s = dist / Math.max(1, d.pinch.d0);
  applyView(c, { fov: Math.max(20, Math.min(300, d.view.fov / s)), roll: d.view.roll + ((angle - d.pinch.a0) * 180) / Math.PI }, d.key + 'p');
}

export function vrWheel(c: Clip, deltaY: number) {
  const v = useVr.getState().rec && liveState.view ? liveState.view : currentView(c);
  applyView(c, { fov: Math.max(20, Math.min(300, v.fov * Math.exp(deltaY * 0.0012))) }, 'vr-wheel-' + c.id);
}

/** Le clip sélectionné est-il une vidéo 360° à cadrer dans l'aperçu ? */
export function vrClipFor(selection: string[], clips: Clip[], move: boolean): Clip | null {
  if (move || selection.length !== 1) return null;
  const c = clips.find((x) => x.id === selection[0]);
  return c?.vr?.enabled ? c : null;
}

// ---------- Interface ----------

/** Barre posée sur l'aperçu quand une vidéo 360° est sélectionnée. */
export function Vr360Hud({ clip: c }: { clip: Clip }) {
  const { rec, gyro, move } = useVr();
  const playing = useEditor((s) => s.playing);
  const raf = useRef(0);
  useEffect(() => {
    if (!rec) return;
    const loop = () => {
      const cur = getClip(liveState.clipId);
      const s = useEditor.getState();
      if (!cur || !s.playing || s.time >= clipEnd(cur) - 1e-3) {
        stopLiveFraming();
        return;
      }
      sampleLive(cur);
      raf.current = requestAnimationFrame(loop);
    };
    raf.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf.current);
  }, [rec, playing]);
  useEffect(() => () => {
    stopGyro();
    if (useVr.getState().rec) stopLiveFraming();
  }, [c.id]);
  const preset = (v: Partial<ViewParams>) => {
    const cur = currentView(c);
    applyView(c, { ...v, yaw: v.yaw ?? cur.yaw }, 'vr-preset-' + Date.now());
    endMerge();
  };
  return (
    <div className="vr-hud" onPointerDown={(e) => e.stopPropagation()}>
      <span className="vr-hud-label"><Globe size={13} /> {move ? 'Déplacer le clip' : rec ? 'Enregistrement du cadrage…' : 'Glisse pour regarder autour'}</span>
      <span className="vr-hud-btns">
        {VR_PRESETS.slice(0, 4).map((p) => (
          <button key={p.id} className="chip" title={`${p.name} — ${p.help}`} onClick={() => preset(p.view)}>{p.icon}<span>{p.name}</span></button>
        ))}
        <button className="chip" title="Image clé de cadrage à cet instant (la caméra ira d'un cadrage à l'autre)" onClick={() => {
          const lt = localTime(c);
          setVrKeyframe(c.id, lt, currentView(c));
          toast('◆ Point de cadrage ajouté. Avance dans la vidéo, change la vue : la caméra suivra.');
        }}><Diamond size={12} /><span>Point clé</span></button>
        <button className={`chip ${rec ? 'rec' : ''}`} title="Lance la lecture : tes mouvements de vue sont enregistrés en direct" onClick={() => (rec ? stopLiveFraming() : startLiveFraming(c))}>
          {rec ? <Square size={11} fill="currentColor" /> : <Circle size={11} fill="currentColor" />}<span>{rec ? 'Arrêter' : 'Cadrer en direct'}</span>
        </button>
        <button className={`chip ${gyro ? 'active' : ''}`} title="Cadrer en bougeant l'iPad ou le téléphone (gyroscope)" onClick={() => (gyro ? stopGyro() : startGyro(c))}><Smartphone size={12} /><span>Gyroscope</span></button>
        <button className={`chip ${move ? 'active' : ''}`} title="Déplacer / redimensionner le clip au lieu de regarder autour" onClick={() => useVr.setState({ move: !move })}><Move size={12} /></button>
      </span>
    </div>
  );
}

export function Vr360Panel({ clip: c, ids }: { clip: Clip; ids: string[] }) {
  const vr = c.vr!;
  const animated = VR_PROPS.some((k) => c.keyframes['vr.' + k]?.length);
  return (
    <>
      <Section title="Vidéo 360°">
        <p className="hint">Fais glisser l'aperçu pour regarder autour, pince (ou molette) pour zoomer, tourne à deux doigts pour l'horizon. Sur iPad, le bouton « Gyroscope » cadre en bougeant la tablette.</p>
        <Row label="Fichier">
          <Segmented
            value={vr.source}
            options={[{ value: 'equirect', label: 'Vidéo 360 (2:1)' }, { value: 'dfisheye', label: 'Brut 2 objectifs' }]}
            onChange={(v) => setVr(ids, { source: v })}
          />
        </Row>
        {vr.source === 'dfisheye' && (
          <>
            <Slider label="Angle des objectifs" value={vr.lensFov} min={184} max={240} step={1} defaultValue={200} format={deg} onChange={(v, k) => setVr(ids, { lensFov: v }, k)} />
            <p className="hint">Mode approximatif, sans l'assemblage ni la stabilisation de la caméra : pour un résultat parfait, exporte d'abord la vidéo en « 360° » depuis l'appli Insta360.</p>
          </>
        )}
      </Section>
      <Section title="Cadrage">
        <div className="chips">
          {VR_PRESETS.map((p) => (
            <button key={p.id} className="chip" title={p.help} onClick={() => {
              const lt = Math.min(Math.max(useEditor.getState().time - c.start, 0), c.duration);
              for (const [k, v] of Object.entries(p.view)) setAnimProp(ids, 'vr.' + k, v as number, { [c.id]: lt }, 'vr-p-' + p.id);
              endMerge();
            }}>{p.icon} {p.name}</button>
          ))}
        </div>
        <AnimSlider clip={c} ids={ids} prop="vr.yaw" label="Direction (gauche / droite)" min={-360} max={360} step={1} def={0} format={deg} />
        <AnimSlider clip={c} ids={ids} prop="vr.pitch" label="Hauteur (haut / bas)" min={-90} max={90} step={1} def={0} format={deg} />
        <AnimSlider clip={c} ids={ids} prop="vr.roll" label="Horizon" min={-180} max={180} step={1} def={0} format={deg} />
        <AnimSlider clip={c} ids={ids} prop="vr.fov" label="Champ de vision (zoom)" min={20} max={300} step={1} def={80} format={deg} />
        <AnimSlider clip={c} ids={ids} prop="vr.planet" label="Normal → petite planète" min={0} max={1} def={0} format={(v) => `${Math.round(v * 100)} %`} />
        <div className="row-btns">
          <button className="btn" onClick={() => setVrKeyframe(c.id, localTime(c), currentView(c))}><Diamond size={13} /> Point clé ici</button>
          <button className="btn" onClick={() => (useVr.getState().rec ? stopLiveFraming() : startLiveFraming(c))}><Circle size={12} /> Cadrer en direct</button>
          <button className="btn" onClick={() => (useVr.getState().gyro ? stopGyro() : startGyro(c))}><Smartphone size={13} /> Gyroscope</button>
        </div>
        {animated && (
          <button className="btn ghost" onClick={() => clearVrKeyframes(c.id, -1, c.duration + 1)}>Effacer le cadrage animé</button>
        )}
        <p className="hint">Les points clés font bouger la caméra en douceur de l'un à l'autre, comme le mode « image clé » d'Insta360. Pour passer de la petite planète à la vue normale, pose un point en « Petite planète » puis un autre en « Vue normale » plus loin.</p>
      </Section>
      <Section title="Avancé" defaultOpen={false}>
        <Row label="Vidéo 360°">
          <Toggle checked={vr.enabled} onChange={(v) => setVr(ids, { enabled: v })} label="Recadrer" />
        </Row>
        <button className="btn ghost" onClick={() => setVr(ids, null)}>Ce n'est pas une vidéo 360°</button>
      </Section>
    </>
  );
}
