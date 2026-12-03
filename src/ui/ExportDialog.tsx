// Fenêtre d'export : vidéo (jusqu'en 8K, codecs au choix), son seul (WAV), image fixe (PNG).

import { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { canEncodeVideo, type VideoCodec } from 'mediabunny';
import { toast, useEditor } from '../state/store';
import { youtubeChapters } from '../ai/transcribe';
import { getClientId, setClientId, uploadToYoutube } from '../export/youtube';
import { CODECS_FOR, exportAudioWav, exportFrame, exportVideo, pickCodecs, type ExportQuality } from '../export/exporter';
import { clipEnd, fmtTime, projectDuration } from '../engine/timeline';
import { Row, Segmented, Select, Slider } from './controls';
import { player } from '../engine/player';
import { busy } from '../desktop';
import { isDesktopApp } from '../platform';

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

const PRESETS: { id: string; name: string; short?: number; fps?: number; quality: ExportQuality | 'custom'; mbps?: number; codec?: 'auto' | VideoCodec; ratio?: [number, number] }[] = [
  { id: 'yt1080', name: 'YouTube 1080p', short: 1080, quality: 'high' },
  { id: 'yt4k', name: 'YouTube 4K', short: 2160, quality: 'very-high' },
  { id: 'tiktok', name: 'TikTok / Reels / Shorts', short: 1080, fps: 30, quality: 'high', ratio: [9, 16] },
  { id: 'insta', name: 'Post Instagram (4:5)', short: 1080, fps: 30, quality: 'high', ratio: [4, 5] },
  { id: 'x', name: 'X / Twitter', short: 720, fps: 30, quality: 'high' },
  { id: 'whatsapp', name: 'WhatsApp / message (léger)', short: 720, fps: 30, quality: 'medium' },
  { id: 'archive', name: 'Archive qualité maximale', quality: 'custom', mbps: 80 },
];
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
  useEffect(() => {
    busy.export = phase.kind === 'running';
    return () => void (busy.export = false);
  }, [phase.kind]);
  const [support, setSupport] = useState('');
  const [resOk, setResOk] = useState<Record<number, boolean>>({});
  const abort = useRef<AbortController | null>(null);
  const started = useRef(0);
  const lastBlob = useRef<Blob | null>(null);
  const chapters = youtubeChapters(project);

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
            id: 'atelier-export',
            startIn: 'videos',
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
        lastBlob.current = res.blob;
      } else if (saveHandle) {
        const f = await saveHandle.getFile();
        size = f.size;
        lastBlob.current = f;
      }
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
  const pxRate = (W * H * fps) / (1920 * 1080 * 30);
  const estimatedMb = estMb ?? ((quality === 'very-high' ? 24 : quality === 'high' ? 12 : 6) * pxRate * duration) / 8;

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
            {mode === 'video' && (
              <Row label="Préréglage">
                <select className="select" value="" onChange={(e) => {
                  const pr = PRESETS.find((x) => x.id === e.target.value);
                  if (!pr) return;
                  if (pr.ratio && Math.abs(project.width / project.height - pr.ratio[0] / pr.ratio[1]) > 0.01) {
                    toast(`Ce préréglage est pensé pour le format ${pr.ratio[0]}:${pr.ratio[1]} : change le format du projet (panneau de droite) pour un résultat sans bandes.`);
                  }
                  if (pr.short) setShort(Math.min(pr.short, 4320));
                  if (pr.fps) setFps(pr.fps);
                  setQuality(pr.quality);
                  if (pr.mbps) setMbps(pr.mbps);
                  setFormat('mp4');
                  setCodec(pr.codec ?? 'auto');
                }}>
                  <option value="">Choisir…</option>
                  {PRESETS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </Row>
            )}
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
            {mode === 'video' && short >= 2160 && <p className="hint">En 4K et plus, garde {isDesktopApp ? 'Atelier' : "l'onglet"} ouvert et branche ton appareil : c'est long et gourmand.</p>}
            {mode === 'video' && !('showSaveFilePicker' in window) && estimatedMb > 1200 && (
              <p className="hint warn-text">Sur iPad / Safari, la vidéo est préparée en mémoire avant d'être enregistrée : au-delà d'environ 1,5 Go, l'export peut échouer. Baisse la résolution ou la qualité, ou exporte en plusieurs parties (entre repères).</p>
            )}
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
            <p className="hint">Garde {isDesktopApp ? 'Atelier' : 'cet onglet'} ouvert pendant l'export. Ton ordinateur fait tout le travail, rien n'est envoyé sur internet.</p>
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
                <Download size={16} /> {isDesktopApp ? 'Enregistrer une autre copie' : 'Télécharger à nouveau'}
              </a>
            )}
            {!phase.url && <p className="hint">Le fichier a été enregistré à l'emplacement choisi.</p>}
            {chapters && (
              <div className="chapters">
                <span className="ctl-label">Chapitres YouTube (à coller dans la description)</span>
                <textarea className="text-area" readOnly rows={Math.min(6, chapters.split('\n').length)} value={chapters} />
                <button className="btn ghost" onClick={() => navigator.clipboard.writeText(chapters).then(() => toast('Chapitres copiés.'))}>Copier</button>
              </div>
            )}
            {lastBlob.current && phase.info.includes('×') && <YoutubeUpload blob={lastBlob.current} title={name} description={chapters} />}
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

function YoutubeUpload({ blob, title, description }: { blob: Blob; title: string; description: string }) {
  const [open, setOpen] = useState(false);
  const [clientId, setCid] = useState(getClientId());
  const [t, setT] = useState(title);
  const [desc, setDesc] = useState(description);
  const [privacy, setPrivacy] = useState<'private' | 'unlisted' | 'public'>('unlisted');
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'up'; p: number } | { kind: 'done'; url: string } | { kind: 'err'; msg: string }>({ kind: 'idle' });
  if (!open) return <button className="btn ghost full" onClick={() => setOpen(true)}>Publier directement sur YouTube…</button>;
  return (
    <div className="yt-box">
      <strong>Publier sur YouTube</strong>
      {!getClientId() && (
        <p className="hint">Première fois : il faut un « ID client OAuth » Google (gratuit, 5 minutes). Le guide pas à pas est dans le README du projet, section « Envoi sur YouTube ».</p>
      )}
      {isDesktopApp && (
        <p className="hint">
          La connexion à Google s'ouvre dans ton navigateur habituel. Dans la console Google, ajoute à ton ID client l'« URI de redirection » <code>http://localhost:47835/youtube</code>.
        </p>
      )}
      <input className="text-input" placeholder="ID client Google (….apps.googleusercontent.com)" value={clientId} onChange={(e) => { setCid(e.target.value); setClientId(e.target.value); }} />
      <input className="text-input" value={t} onChange={(e) => setT(e.target.value)} placeholder="Titre" />
      <textarea className="text-area" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Description" />
      <Segmented value={privacy} options={[{ value: 'private', label: 'Privée' }, { value: 'unlisted', label: 'Non répertoriée' }, { value: 'public', label: 'Publique' }]} onChange={setPrivacy} />
      {state.kind === 'up' && <div className="progress"><div className="progress-bar" style={{ width: `${Math.round(state.p * 100)}%` }} /></div>}
      {state.kind === 'done' && <a className="btn primary full" href={state.url} target="_blank" rel="noreferrer">Voir sur YouTube</a>}
      {state.kind === 'err' && <p className="error-text">{state.msg}</p>}
      <button className="btn primary full" disabled={!clientId || state.kind === 'up'} onClick={async () => {
        setState({ kind: 'up', p: 0 });
        try {
          const url = await uploadToYoutube(blob, { title: t, description: desc, privacy, tags: [] }, (p) => setState({ kind: 'up', p }));
          setState({ kind: 'done', url });
        } catch (e) {
          setState({ kind: 'err', msg: (e as Error).message });
        }
      }}>Envoyer</button>
    </div>
  );
}
