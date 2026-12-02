// Fenêtre d'export : réglages, progression, téléchargement.

import { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { useEditor } from '../state/store';
import { exportVideo, pickCodecs, type ExportQuality } from '../export/exporter';
import { fmtTime, projectDuration } from '../engine/timeline';
import { Row, Segmented, Select } from './controls';
import { player } from '../engine/player';

const CODEC_NAMES: Record<string, string> = { avc: 'H.264', hevc: 'H.265 (HEVC)', vp9: 'VP9', vp8: 'VP8', av1: 'AV1', aac: 'AAC', opus: 'Opus' };

type Phase = { kind: 'setup' } | { kind: 'running'; p: number; label: string } | { kind: 'done'; url: string | null; size: number; name: string; codecs: string } | { kind: 'error'; message: string };

export function ExportDialog() {
  const project = useEditor((s) => s.project);
  const [name, setName] = useState(project.name || 'Mon vlog');
  const [format, setFormat] = useState<'mp4' | 'webm'>('mp4');
  const [short, setShort] = useState(Math.min(project.width, project.height));
  const [fps, setFps] = useState(project.fps);
  const [quality, setQuality] = useState<ExportQuality>('high');
  const [phase, setPhase] = useState<Phase>({ kind: 'setup' });
  const [support, setSupport] = useState<string>('');
  const abort = useRef<AbortController | null>(null);
  const started = useRef(0);

  const k = short / Math.min(project.width, project.height);
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const W = even(project.width * k);
  const H = even(project.height * k);
  const duration = projectDuration(project);

  useEffect(() => {
    let alive = true;
    setSupport('');
    pickCodecs(format, W, H).then((c) => {
      if (!alive) return;
      if (!c.video) setSupport(`⚠️ Ton navigateur ne peut pas encoder ce format en ${W}×${H}.`);
      else setSupport(`Vidéo ${CODEC_NAMES[c.video] ?? c.video}${c.audio ? ` · son ${CODEC_NAMES[c.audio] ?? c.audio}` : ' · ⚠️ sans son (encodeur audio indisponible)'}`);
    });
    return () => {
      alive = false;
    };
  }, [format, W, H]);

  useEffect(() => () => abort.current?.abort(), []);

  const close = () => {
    if (phase.kind === 'running' && !confirm("Annuler l'export en cours ?")) return;
    abort.current?.abort();
    if (phase.kind === 'done' && phase.url) URL.revokeObjectURL(phase.url);
    useEditor.setState({ exportOpen: false });
  };

  const start = async () => {
    player.pause();
    const fileName = `${name.replace(/[\\/:*?"<>|]+/g, '-') || 'video'}.${format}`;
    let saveHandle: FileSystemFileHandle | undefined;
    const w = window as unknown as { showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle> };
    // Sur Chrome/Edge : on choisit l'emplacement d'abord, et la vidéo est écrite directement sur le disque.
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
    const ctrl = new AbortController();
    abort.current = ctrl;
    started.current = performance.now();
    setPhase({ kind: 'running', p: 0, label: 'Préparation…' });
    try {
      const res = await exportVideo(useEditor.getState().project, {
        width: W,
        height: H,
        fps,
        quality,
        format,
        saveHandle,
        signal: ctrl.signal,
        onProgress: (p, label) => setPhase({ kind: 'running', p, label }),
      });
      let url: string | null = null;
      let size = 0;
      if (res.blob) {
        url = URL.createObjectURL(res.blob);
        size = res.blob.size;
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
      } else if (saveHandle) {
        size = (await saveHandle.getFile()).size;
      }
      setPhase({
        kind: 'done',
        url,
        size,
        name: fileName,
        codecs: `${CODEC_NAMES[res.videoCodec] ?? res.videoCodec}${res.audioCodec ? ' + ' + (CODEC_NAMES[res.audioCodec] ?? res.audioCodec) : ''}`,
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
    const rest = (el / phase.p) * (1 - phase.p);
    return `environ ${fmtTime(rest)} restantes`;
  })();

  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && phase.kind !== 'running' && close()}>
      <div className="modal">
        <div className="modal-head">
          <h3>Exporter la vidéo</h3>
          <button className="icon-btn" onClick={close}>
            <X size={18} />
          </button>
        </div>
        {phase.kind === 'setup' && (
          <div className="modal-body">
            <Row label="Nom">
              <input className="text-input" value={name} onChange={(e) => setName(e.target.value)} />
            </Row>
            <Row label="Format">
              <Segmented value={format} options={[{ value: 'mp4', label: 'MP4 (recommandé)' }, { value: 'webm', label: 'WebM' }]} onChange={setFormat} />
            </Row>
            <Row label="Résolution">
              <Select
                value={String(short)}
                options={[480, 720, 1080, 1440, 2160].map((s) => ({ value: String(s), label: `${s}p${s === 2160 ? ' (4K)' : s === 1440 ? ' (2K)' : ''}` }))}
                onChange={(v) => setShort(parseInt(v, 10))}
              />
            </Row>
            <Row label="Images / seconde">
              <Select value={String(fps)} options={[24, 25, 30, 50, 60].map((f) => ({ value: String(f), label: `${f} i/s` }))} onChange={(v) => setFps(parseInt(v, 10))} />
            </Row>
            <Row label="Qualité">
              <Segmented
                value={quality}
                options={[
                  { value: 'medium', label: 'Légère' },
                  { value: 'high', label: 'Haute' },
                  { value: 'very-high', label: 'Maximale' },
                ]}
                onChange={setQuality}
              />
            </Row>
            <div className="export-summary">
              <span>{W} × {H}</span>
              <span>{fmtTime(duration)}</span>
              <span>{support || 'Vérification…'}</span>
            </div>
            <button className="btn primary full big" disabled={duration <= 0} onClick={start}>
              <Download size={18} /> Exporter
            </button>
            {duration <= 0 && <p className="hint">Ajoute des clips à la timeline pour pouvoir exporter.</p>}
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
              {phase.name} · {(phase.size / 1024 / 1024).toFixed(1)} Mo · {phase.codecs}
            </p>
            {phase.url && (
              <a className="btn primary full" href={phase.url} download={phase.name}>
                <Download size={16} /> Télécharger à nouveau
              </a>
            )}
            {!phase.url && <p className="hint">La vidéo a été enregistrée à l'emplacement choisi.</p>}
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
