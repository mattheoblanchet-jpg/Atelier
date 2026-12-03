// Onglet « Modèles » : modèles à remplir (TikTok, Reels, YouTube), styles rapides et modèles personnels.
// Et le panneau d'une case vide (inspecteur) pour choisir le média qui la remplace.

import { useState } from 'react';
import { ImagePlus, Save, Trash2, Wand2 } from 'lucide-react';
import type { Clip } from '../types';
import { useEditor, toast } from '../state/store';
import { fillAllPlaceholders, fillPlaceholder } from '../state/actions';
import { TEMPLATES } from '../state/templates';
import {
  FILL_CATS, FILL_TEMPLATES, applyFillTemplate, applyMyTemplate, deleteMyTemplate, loadMyTemplates, saveCurrentAsTemplate, templateDuration,
  type MyTemplate,
} from '../state/fillTemplates';
import { importFiles, pickFiles } from '../persist/session';
import { useMedia } from '../media/registry';

const fmtS = (s: number) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')}`);

/** Importe des fichiers puis remplit les cases vides avec, dans l'ordre. */
async function importAndFill() {
  const items = await pickFiles('media');
  if (!items.length) return;
  const added = await importFiles(items);
  const ids = added.filter((a) => a.kind === 'video' || a.kind === 'image').map((a) => a.id);
  const n = fillAllPlaceholders(ids);
  toast(n ? `${n} case${n > 1 ? 's' : ''} remplie${n > 1 ? 's' : ''}.` : 'Aucune case à remplir.');
}

export function TemplatesTab() {
  const [busy, setBusy] = useState<string | null>(null);
  const [cat, setCat] = useState<string>(() => (useEditor.getState().project.height > useEditor.getState().project.width ? 'TikTok / Reels' : 'Tout'));
  const [mine, setMine] = useState<MyTemplate[]>(() => loadMyTemplates());
  const slots = useEditor((s) => s.project.clips.filter((c) => c.placeholder).length);
  const run = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };
  const list = FILL_TEMPLATES.filter((t) => cat === 'Tout' || t.cat === cat);
  return (
    <div className="tab-pane">
      {slots > 0 && (
        <div className="slot-banner">
          <strong>{slots} case{slots > 1 ? 's' : ''} à remplir</strong>
          <span>Glisse une vidéo sur une case violette de la timeline, ou :</span>
          <div className="row-btns">
            <button className="btn primary" onClick={() => {
              const n = fillAllPlaceholders();
              toast(n ? `${n} case${n > 1 ? 's' : ''} remplie${n > 1 ? 's' : ''} avec ta médiathèque.` : "Ta médiathèque est vide : importe d'abord des vidéos.");
            }}><Wand2 size={14} /> Remplir avec ma médiathèque</button>
            <button className="btn" onClick={() => importAndFill()}><ImagePlus size={14} /> Importer et remplir</button>
          </div>
        </div>
      )}
      <h4 className="pane-title">Modèles à remplir</h4>
      <p className="hint">Rythme calé sur la musique, transitions, effets et textes déjà placés : il ne reste qu'à mettre tes vidéos. Tout s'annule d'un seul Ctrl/Cmd+Z.</p>
      <div className="chips">
        {['Tout', ...FILL_CATS].map((c) => (
          <button key={c} className={`chip ${cat === c ? 'active' : ''}`} onClick={() => setCat(c)}>{c}</button>
        ))}
      </div>
      <div className="tpl-grid">
        {list.map((t) => (
          <button key={t.id} className="tpl-card" disabled={!!busy} onClick={() => run(t.id, () => applyFillTemplate(t))} title={t.desc}>
            <span className={`tpl-frame r-${t.ratio.replace(':', 'x')}`}><span>{t.emoji}</span></span>
            <span className="tpl-meta">
              <strong>{t.name}{busy === t.id ? ' — en cours…' : ''}</strong>
              <span>{t.desc}</span>
              <em>{t.ratio} · {t.slots.length} plans · {fmtS(templateDuration(t))}</em>
            </span>
          </button>
        ))}
      </div>

      <h4 className="pane-title">Mes modèles</h4>
      <button className="btn" onClick={() => {
        const name = prompt('Nom du modèle :', useEditor.getState().project.name);
        if (name == null) return;
        if (saveCurrentAsTemplate(name)) setMine(loadMyTemplates());
      }}><Save size={14} /> Enregistrer mon montage comme modèle</button>
      {!mine.length && <p className="hint">Tes vidéos deviennent des cases à remplir ; textes, effets, transitions et rythme sont gardés. Idéal pour garder le même style d'une vidéo à l'autre.</p>}
      {mine.map((t) => (
        <div key={t.id} className="my-tpl">
          <button className="my-tpl-main" disabled={!!busy} onClick={() => applyMyTemplate(t)}>
            <strong>{t.name}</strong>
            <span>{t.width > t.height ? '16:9' : t.width === t.height ? '1:1' : '9:16'} · {t.slots} case{t.slots > 1 ? 's' : ''} · {fmtS(t.duration)}</span>
          </button>
          <button className="icon-btn" title="Supprimer ce modèle" onClick={() => {
            if (!confirm(`Supprimer le modèle « ${t.name} » ?`)) return;
            deleteMyTemplate(t.id);
            setMine(loadMyTemplates());
          }}><Trash2 size={14} /></button>
        </div>
      ))}

      <h4 className="pane-title">Styles rapides (sur ton montage actuel)</h4>
      {TEMPLATES.map((t) => (
        <button key={t.id} className="template" disabled={!!busy} onClick={() => run(t.id, t.run)}>
          <span className="template-emoji">{t.emoji}</span>
          <span className="template-meta">
            <strong>{t.name}{busy === t.id ? ' — en cours…' : ''}</strong>
            <span>{t.description}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

/** Inspecteur d'une case vide : choisir le média qui la remplit. */
export function SlotPanel({ clip: c }: { clip: Clip }) {
  const assets = useEditor((s) => s.project.assets.filter((a) => a.kind === 'video' || a.kind === 'image'));
  const thumbs = useMedia((s) => s.thumbs);
  return (
    <div className="slot-panel">
      <p className="hint"><strong>{c.placeholder?.label}</strong> · {c.duration.toFixed(1).replace('.', ',')} s. Choisis la vidéo ou la photo à mettre ici (les effets et transitions de la case sont gardés).</p>
      <div className="slot-assets">
        {assets.map((a) => (
          <button key={a.id} className="slot-asset" title={a.name} onClick={() => fillPlaceholder(c.id, a.id)}>
            {thumbs[a.id] ? <img src={thumbs[a.id]} alt="" /> : <span>{a.kind === 'video' ? '🎞️' : '🖼️'}</span>}
            <em>{a.name}</em>
          </button>
        ))}
      </div>
      {!assets.length && <p className="hint">Ta médiathèque est vide.</p>}
      <div className="row-btns">
        <button className="btn" onClick={async () => {
          const items = await pickFiles('media');
          const added = await importFiles(items);
          const a = added.find((x) => x.kind === 'video' || x.kind === 'image');
          if (a) fillPlaceholder(c.id, a.id);
        }}><ImagePlus size={14} /> Importer…</button>
        <button className="btn ghost" onClick={() => fillAllPlaceholders()}><Wand2 size={14} /> Remplir toutes les cases</button>
      </div>
    </div>
  );
}
