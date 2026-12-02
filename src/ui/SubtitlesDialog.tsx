// Fenêtre « Sous-titres automatiques » : transcription Whisper, style, export SRT.

import { useMemo, useState } from 'react';
import { Captions, Download, X } from 'lucide-react';
import { useEditor } from '../state/store';
import { CAPTION_STYLES, LANGUAGES, WHISPER_MODELS, groupWords, placeCaptions, toSrt, transcribeClip, type Word } from '../ai/transcribe';
import { Row, Select, Slider } from './controls';
import { updateClips } from '../state/actions';

const download = (text: string, name: string, type = 'text/plain') => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
};

export function SubtitlesDialog({ onClose }: { onClose: () => void }) {
  const project = useEditor((s) => s.project);
  const withAudio = useMemo(() => new Set(project.assets.filter((a) => a.hasAudio).map((a) => a.id)), [project.assets]);
  const sources = project.clips.filter((c) => (c.type === 'video' || c.type === 'audio') && c.assetId && withAudio.has(c.assetId) && !c.hold);
  const [picked, setPicked] = useState<string[]>(() => sources.filter((c) => !c.muted && c.type === 'video').map((c) => c.id));
  const [lang, setLang] = useState('french');
  const [model, setModel] = useState(WHISPER_MODELS[1].id);
  const [style, setStyle] = useState('tiktok');
  const [maxChars, setMaxChars] = useState(project.height > project.width ? 22 : 34);
  const [phase, setPhase] = useState<{ kind: 'setup' } | { kind: 'run'; p: number; label: string } | { kind: 'done'; n: number } | { kind: 'error'; msg: string }>({ kind: 'setup' });
  const captions = project.clips.filter((c) => c.role === 'caption');

  const run = async () => {
    const clips = sources.filter((c) => picked.includes(c.id));
    if (!clips.length) return;
    try {
      const words: Word[] = [];
      for (let i = 0; i < clips.length; i++) {
        const c = clips[i];
        if (c.reverse || c.speedCurve) continue;
        const w = await transcribeClip(c, { model, language: lang }, (f, label) =>
          setPhase({ kind: 'run', p: (i + f) / clips.length, label }),
        );
        words.push(...w);
      }
      words.sort((a, b) => a.start - b.start);
      const caps = groupWords(words, maxChars);
      placeCaptions(caps, style);
      setPhase({ kind: 'done', n: caps.length });
    } catch (e) {
      console.error(e);
      setPhase({ kind: 'error', msg: (e as Error).message || String(e) });
    }
  };

  const restyle = (id: string) => {
    setStyle(id);
    const cs = CAPTION_STYLES.find((s) => s.id === id);
    if (!cs || !captions.length) return;
    updateClips(captions.map((c) => c.id), (c) => {
      if (c.text) Object.assign(c.text, cs.style);
      c.anim = cs.karaoke
        ? { ...c.anim, inType: 'words-fade', inDuration: Math.max(0.2, c.duration * 0.8), outType: 'none' }
        : { ...c.anim, inType: 'fade', inDuration: 0.08, outType: 'fade', outDuration: 0.08 };
    });
  };

  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && phase.kind !== 'run' && onClose()}>
      <div className="modal wide">
        <div className="modal-head">
          <h3><Captions size={18} /> Sous-titres automatiques</h3>
          <button className="icon-btn" onClick={onClose} disabled={phase.kind === 'run'}><X size={18} /></button>
        </div>
        {phase.kind === 'run' ? (
          <div className="modal-body">
            <div className="progress"><div className="progress-bar" style={{ width: `${Math.round(phase.p * 100)}%` }} /></div>
            <div className="progress-text"><strong>{Math.round(phase.p * 100)} %</strong><span>{phase.label}</span></div>
            <p className="hint">La reconnaissance vocale tourne sur ton ordinateur : ta voix n'est envoyée nulle part. Le premier lancement télécharge le modèle, ensuite c'est instantané.</p>
          </div>
        ) : (
          <div className="modal-body">
            {phase.kind === 'done' && <p className="ok-text">✓ {phase.n} sous-titres créés sur la piste « Sous-titres ». Corrige un mot en cliquant sur son clip.</p>}
            {phase.kind === 'error' && <p className="error-text">La transcription a échoué : {phase.msg}</p>}
            <div className="pick-list">
              <span className="ctl-label">Clips à écouter</span>
              {sources.length === 0 && <p className="hint">Aucun clip avec du son dans la timeline.</p>}
              {sources.map((c) => (
                <label key={c.id} className="pick">
                  <input type="checkbox" checked={picked.includes(c.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, c.id] : picked.filter((x) => x !== c.id))} />
                  <span>{c.name}</span>
                  <small>{c.type === 'audio' ? 'son' : 'vidéo'}{c.reverse || c.speedCurve ? ' · non pris en charge (inversé / rampe)' : ''}</small>
                </label>
              ))}
              <p className="hint">Décoche la musique : seules les voix doivent être écoutées.</p>
            </div>
            <Row label="Langue"><Select value={lang} options={LANGUAGES.map((l) => ({ value: l.id, label: l.label }))} onChange={setLang} /></Row>
            <Row label="Qualité"><Select value={model} options={WHISPER_MODELS.map((m) => ({ value: m.id, label: m.label }))} onChange={setModel} /></Row>
            <Slider label="Longueur max. d'une ligne" value={maxChars} min={10} max={60} step={1} format={(v) => `${v} car.`} onChange={(v) => setMaxChars(v)} />
            <span className="ctl-label">Style</span>
            <div className="caption-styles">
              {CAPTION_STYLES.map((cs) => (
                <button key={cs.id} className={`cap-style ${style === cs.id ? 'active' : ''}`} onClick={() => restyle(cs.id)}>
                  <span style={{
                    fontFamily: `"${cs.style.fontFamily}", system-ui`, color: cs.style.color, fontWeight: cs.style.bold ? 700 : 400,
                    textTransform: cs.style.uppercase ? 'uppercase' : 'none', background: cs.style.bgOpacity ? cs.style.bgColor : 'transparent',
                    WebkitTextStroke: cs.style.strokeWidth ? `1px ${cs.style.strokeColor}` : undefined,
                  }}>Ton texte</span>
                  <small>{cs.name}</small>
                </button>
              ))}
            </div>
            <button className="btn primary full big" disabled={!picked.length} onClick={run}>
              <Captions size={18} /> {captions.length ? 'Regénérer les sous-titres' : 'Générer les sous-titres'}
            </button>
            {captions.length > 0 && (
              <button className="btn ghost full" onClick={() => download(toSrt(project), `${project.name || 'sous-titres'}.srt`)}>
                <Download size={15} /> Exporter le fichier .srt (YouTube, etc.)
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
