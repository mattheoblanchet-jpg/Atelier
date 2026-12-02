// Fenêtre d'export : vidéo (jusqu'en 8K, codecs au choix), son seul (WAV), image fixe (PNG).

import { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { canEncodeVideo, type VideoCodec } from 'mediabunny';
import { useEditor } from '../state/store';
import { CODECS_FOR, exportAudioWav, exportFrame, exportVideo, pickCodecs, type ExportQuality } from '../export/exporter';
import { clipEnd, fmtTime, projectDuration } from '../engine/timeline';
import { Row, Segmented, Select, Slider } from './controls';
import { player } from '../engine/player';

const CODEC_NAMES: Record<string, string> = { avc: 'H.264', hevc: 'H.265 (HEVC)', vp9: 'VP9', vp8: 'VP8', av1: 'AV1', aac: 'AAC', opus: 'Opus' };
const RESOLUTIONS = [
  { short: 360, label: '360p' },
  { short: 480, label: '480p' },
  { short: 720, label: '720p (HD)' },
  { short: 1080, label: '1080p (Full HD)' },
  { short: 1440, label: '1440p (2K)' },
  { short: 2160, label: '2160p (4K)' },
  { short: 2880, label: '2880p (5K)' },
  { short: 4320, label: '4320p (8K)' },
];
const FPS = [24, 25, 30, 48, 50, 60, 90, 120];

type Mode = 'video' | 'audio' | 'frame';
type Range = 'all' | 'selection' | 'markers';
type Phase =
  | { kind: 'setup' }
  | { kind: 'running'; p: number; label: string }
  | { kind: 'done'; url: string | null; size: number; name: string; info: string }
  | { kind: 'error'; message: string };

const safeName = (n: string) => n.replace(/[\\/:*?"<>|]+/g, '-') || 'video';

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  return url;
}

export function ExportDialog() {
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const [mode, setMode] = useState<Mode>('video');
  const [name, setName] = useState(project.name || 'Mon vlog');
  const [format, setFormat] = useState<'mp4' | 'webm'>('mp4');
  const [codec, setCodec] = useState<'auto' | VideoCodec>('auto');
  const [short, setShort] = useState(Math.min(project.width, project.height));
  const [fps, setFps] = useState(project.fps);
  const [quality, setQuality] = useState<ExportQuality | 'custom'>('high');
  const [mbps, setMbps] = useState(20);
  const [range, setRange] = useState<Range>('all');
  const [phase, setPhase] = useState<Phase>({ kind: 'setup' });
  const [support, setSupport] = useState('');
  const [resOk, setResOk] = useState<Record<number, boolean>>({});
  const abort = useRef<AbortController | null>(null);
  const started = useRef(0);

  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const k = short / Math.min(project.width, project.height);
  const W = even(project.width * k);
  const H = even(project.height * k);
  const total = projectDuration(project);
  const sel = project.clips.filter((c) => selection.includes(c.id));
  const marks = [...project.markers].sort((a, b) => a.t - b.t);
  const span: [number, number] =
    range === 'selection' && sel.length
      ? [Math.min(...sel.map((c) => c.start)), Math.max(...sel.map(clipEnd))]
      : range === 'markers' && marks.length >= 2
        ? [marks[0].t, marks[marks.length - 1].t]
        : [0, total];
  const duration = span[1] - span[0];

  // Compatibilité du codec avec chaque résolution.
  useEffect(() => {
    let alive = true;
    (async () => {
      const ok: Record<number, boolean> = {};
      for (const r of RESOLUTIONS) {
        const kk = r.short / Math.min(project.width, project.height);
        const w = even(project.width * kk);
        const h = even(project.height * kk);
        const list = codec === 'auto' ? CODECS_FOR[format] : [codec];
        let any = false;
        for (const c of list) {
          if (await canEncodeVideo(c, { width: w, height: h }).catch(() => false)) {
            any = true;
            break;
          }
        }
        ok[r.short] = any;
      }
      if (alive) setResOk(ok);
    })();
    return () => {
      alive = false;
    };
  }, [format, codec, project.width, project.height]);

  useEffect(() => {
    let alive = true;
    setSupport('');
    pickCodecs(format, W, H, codec === 'auto' ? undefined : codec).then((c) => {
      if (!alive) return;
      if (!c.video) setSupport(`⚠️ Ton navigateur ne peut pas encoder ce format en ${W}×${H}.`);
      else setSupport(`Vidéo ${CODEC_NAMES[c.video] ?? c.video}${c.audio ? ` · son ${CODEC_NAMES[c.audio] ?? c.audio}` : ' · ⚠️ sans son (encodeur audio indisponible)'}`);
    });
    return () => {
      alive = false;
    };
  }, [format, codec, W, H]);

  useEffect(() => {
    if (format === 'webm' && (codec === 'avc' || codec === 'hevc')) setCodec('auto');
  }, [format, codec]);

  useEffect(() => () => abort.current?.abort(), []);

  const close = () => {
    if (phase.kind === 'running' && !confirm("Annuler l'export en cours ?")) return;
    abort.current?.abort();
    if (phase.kind === 'done' && phase.url) URL.revokeObjectURL(phase.url);
    useEditor.setState({ exportOpen: false });
  };

  const run = async () => {
    player.pause();
    const ctrl = new AbortController();
    abort.current = ctrl;
    started.current = performance.now();
    try {
      if (mode === 'frame') {
        setPhase({ kind: 'running', p: 0.5, label: "Rendu de l'image…" });
        const blob = await exportFrame(useEditor.getState().project, useEditor.getState().time, W, H);
        const fileName = `${safeName(name)}-${fmtTime(useEditor.getState().time).replace(':', 'm')}s.png`;
        const url = download(blob, fileName);
        setPhase({ kind: 'done', url, size: blob.size, name: fileName, info: `PNG ${W}×${H}` });
        return;
      }
      if (mode === 'audio') {
        setPhase({ kind: 'running', p: 0, label: 'Mixage du son…' });
        const blob = await exportAudioWav(useEditor.getState().project, span, ctrl.signal, (f) => setPhase({ kind: 'running', p: f * 0.95, label: 'Mixage du son…' }));
        const fileName = `${safeName(name)}.wav`;
        const url = download(blob, fileName);
        setPhase({ kind: 'done', url, size: blob.size, name: fileName, info: 'WAV 48 kHz 16 bits stéréo' });
        return;
      }
      const fileName = `${safeName(name)}.${format}`;
      let saveHandle: FileSystemFileHandle | undefined;
      const w = window as unknown as { showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle> };
      // Sur Chrome/Edge : la vidéo est écrite directement sur le disque (indispensable en 4K/8K).
      if (w.showSaveFilePicker) {
        try {
          saveHandle = await w.showSaveFilePicker({
            suggestedName: fileName,
            types: [{ description: format.toUpperCase(), accept: { [format === 'mp4' ? 'video/mp4' : 'video/webm']: [`.${format}`] } }],
          });
        } catch (e) {
          if ((e as Error).name === 'AbortError') return;
          saveHandle = undefined;
        }
      }
      setPhase({ kind: 'running', p: 0, label: 'Préparation…' });
      const res = await exportVideo(useEditor.getState().project, {
        width: W,
        height: H,
        fps,
        quality: quality === 'custom' ? 'high' : quality,
        bitrate: quality === 'custom' ? mbps * 1_000_000 : undefined,
        videoCodec: codec === 'auto' ? undefined : codec,
        format,
        range: span,
        saveHandle,
        signal: ctrl.signal,
        onProgress: (p, label) => setPhase({ kind: 'running', p, label }),
      });
      let url: string | null = null;
      let size = 0;
      if (res.blob) {
        url = download(res.blob, fileName);
        size = res.blob.size;
      } else if (saveHandle) size = (await saveHandle.getFile()).size;
      setPhase({
        kind: 'done',
        url,
        size,
        name: fileName,
        info: `${W}×${H} · ${fps} i/s · ${CODEC_NAMES[res.videoCodec] ?? res.videoCodec}${res.audioCodec ? ' + ' + (CODEC_NAMES[res.audioCodec] ?? res.audioCodec) : ''}`,
      });
    } catch (e) {
      if ((e as Error).name === 'AbortError') setPhase({ kind: 'setup' });
      else {
        console.error(e);
        setPhase({ kind: 'error', message: (e as Error).message || String(e) });
      }
    }
  };

  const eta = (() => {
    if (phase.kind !== 'running' || phase.p < 0.08) return '';
    const el = (performance.now() - started.current) / 1000;
    return `environ ${fmtTime((el / phase.p) * (1 - phase.p))} restantes`;
  })();

  const estMb = quality === 'custom' ? (mbps * duration) / 8 : null;

  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && phase.kind !== 'running' && close()}>
      <div className="modal wide">
        <div className="modal-head">
          <h3>Exporter</h3>
          <button className="icon-btn" onClick={close}>
            <X size={18} />
          </button>
        </div>
        {phase.kind === 'setup' && (
          <div className="modal-body">
            <Segmented
              value={mode}
              options={[
                { value: 'video', label: 'Vidéo' },
                { value: 'audio', label: 'Son seul (WAV)' },
                { value: 'frame', label: 'Image (PNG)' },
              ]}
              onChange={setMode}
            />
            <Row label="Nom">
              <input className="text-input" value={name} onChange={(e) => setName(e.target.value)} />
            </Row>
            {mode !== 'audio' && (
              <Row label="Résolution">
                <select className="select" value={String(short)} onChange={(e) => setShort(parseInt(e.target.value, 10))}>
                  {RESOLUTIONS.map((r) => (
                    <option key={r.short} value={r.short} disabled={mode === 'video' && resOk[r.short] === false}>
                      {r.label}{mode === 'video' && resOk[r.short] === false ? ' — non pris en charge' : ''}
                    </option>
                  ))}
                </select>
              </Row>
            )}
            {mode === 'video' && (
              <>
                <Row label="Format">
                  <Segmented value={format} options={[{ value: 'mp4', label: 'MP4 (recommandé)' }, { value: 'webm', label: 'WebM' }]} onChange={setFormat} />
                </Row>
                <Row label="Codec">
                  <Select
                    value={codec}
                    options={[
                      { value: 'auto', label: 'Automatique (le plus compatible)' },
                      ...CODECS_FOR[format].map((c) => ({ value: c, label: CODEC_NAMES[c] + (c === 'hevc' ? ' · fichiers plus légers' : c === 'av1' ? ' · le plus efficace' : '') })),
                    ]}
                    onChange={(v) => setCodec(v as 'auto' | VideoCodec)}
                  />
                </Row>
                <Row label="Images / seconde">
                  <Select value={String(fps)} options={FPS.map((f) => ({ value: String(f), label: `${f} i/s${f >= 90 ? ' (ralenti)' : ''}` }))} onChange={(v) => setFps(parseInt(v, 10))} />
                </Row>
                <Row label="Qualité">
                  <Segmented
                    value={quality}
                    options={[
                      { value: 'medium', label: 'Légère' },
                      { value: 'high', label: 'Haute' },
                      { value: 'very-high', label: 'Maximale' },
                      { value: 'custom', label: 'Débit' },
                    ]}
                    onChange={setQuality}
                  />
                </Row>
                {quality === 'custom' && (
                  <Slider label="Débit vidéo" value={mbps} min={1} max={200} step={1} format={(v) => `${v} Mb/s`} onChange={(v) => setMbps(v)} />
                )}
              </>
            )}
            {mode !== 'frame' && (
              <Row label="Partie à exporter">
                <Select
                  value={range}
                  options={[
                    { value: 'all', label: 'Tout le montage' },
                    ...(sel.length ? [{ value: 'selection' as Range, label: 'Les clips sélectionnés' }] : []),
                    ...(marks.length >= 2 ? [{ value: 'markers' as Range, label: 'Du premier au dernier repère' }] : []),
                  ]}
                  onChange={setRange}
                />
              </Row>
            )}
            <div className="export-summary">
              {mode !== 'audio' && <span>{W} × {H}</span>}
              {mode === 'frame' ? <span>Image au curseur ({fmtTime(useEditor.getState().time, project.fps, true)})</span> : <span>{fmtTime(duration)}</span>}
              {mode === 'video' && <span>{support || 'Vérification…'}</span>}
              {estMb !== null && <span>≈ {estMb.toFixed(0)} Mo</span>}
            </div>
            <button className="btn primary full big" disabled={mode !== 'frame' && duration <= 0} onClick={run}>
              <Download size={18} /> Exporter
            </button>
            {duration <= 0 && mode !== 'frame' && <p className="hint">Ajoute des clips à la timeline pour pouvoir exporter.</p>}
            {mode === 'video' && short >= 2160 && <p className="hint">En 4K et plus, garde l'onglet ouvert et branche ton ordinateur : c'est long et gourmand.</p>}
          </div>
        )}
        {phase.kind === 'running' && (
          <div className="modal-body">
            <div className="progress">
              <div className="progress-bar" style={{ width: `${Math.round(phase.p * 100)}%` }} />
            </div>
            <div className="progress-text">
              <strong>{Math.round(phase.p * 100)} %</strong>
              <span>{phase.label}</span>
              <span className="muted">{eta}</span>
            </div>
            <p className="hint">Garde cet onglet ouvert pendant l'export. Ton ordinateur fait tout le travail, rien n'est envoyé sur internet.</p>
            <button className="btn ghost full" onClick={() => abort.current?.abort()}>
              Annuler
            </button>
          </div>
        )}
        {phase.kind === 'done' && (
          <div className="modal-body center">
            <div className="done-check">✓</div>
            <h4>C'est prêt !</h4>
            <p className="muted">
              {phase.name} · {(phase.size / 1024 / 1024).toFixed(1)} Mo · {phase.info}
            </p>
            {phase.url && (
              <a className="btn primary full" href={phase.url} download={phase.name}>
                <Download size={16} /> Télécharger à nouveau
              </a>
            )}
            {!phase.url && <p className="hint">Le fichier a été enregistré à l'emplacement choisi.</p>}
            <button className="btn ghost full" onClick={() => setPhase({ kind: 'setup' })}>
              Nouvel export
            </button>
          </div>
        )}
        {phase.kind === 'error' && (
          <div className="modal-body">
            <p className="error-text">L'export a échoué : {phase.message}</p>
            <button className="btn ghost full" onClick={() => setPhase({ kind: 'setup' })}>
              Réessayer
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
