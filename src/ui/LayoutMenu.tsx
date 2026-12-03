// Menu « Disposition » : personnaliser l'écran de montage.

import { useState } from 'react';
import { LayoutDashboard, Trash2 } from 'lucide-react';
import { LAYOUT_PRESETS, applyPreset, deleteLayout, loadLayout, resetLayout, saveLayout, setLayout, useLayout } from '../state/layout';
import type { LeftTab } from '../state/store';
import { Row, Segmented, Toggle } from './controls';

const TABS: { id: LeftTab; label: string }[] = [
  { id: 'media', label: 'Médias' },
  { id: 'audio', label: 'Audio' },
  { id: 'sfx', label: 'Bruitages' },
  { id: 'text', label: 'Texte' },
  { id: 'stickers', label: 'Stickers' },
  { id: 'face', label: 'Visage' },
  { id: 'effects', label: 'Effets' },
  { id: 'filters', label: 'Filtres' },
  { id: 'transitions', label: 'Transitions' },
  { id: 'templates', label: 'Modèles' },
];

const ACCENTS = ['#ff5a5f', '#7c5cff', '#2f80ff', '#00b894', '#ffb020', '#ff4fa3', '#e5e7eb'];

export function LayoutMenu() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const L = useLayout((s) => s.layout);
  const saved = useLayout((s) => s.saved);
  return (
    <div className="project-menu">
      <button className="icon-btn" title="Disposition de l'écran" onClick={() => setOpen(!open)}>
        <LayoutDashboard size={17} />
      </button>
      {open && (
        <>
          <div className="menu-back" onClick={() => setOpen(false)} />
          <div className="menu layout-menu">
            <h4>Disposition de l'écran</h4>
            <div className="preset-grid">
              {LAYOUT_PRESETS.map((p) => (
                <button key={p.id} className="layout-preset" onClick={() => applyPreset(p.id)} title={p.description}>
                  <strong>{p.name}</strong>
                  <small>{p.description}</small>
                </button>
              ))}
            </div>
            <h5>Panneaux visibles</h5>
            <Row label="Bibliothèque"><Toggle checked={L.showLeft} onChange={(v) => setLayout({ showLeft: v })} /></Row>
            <Row label="Réglages"><Toggle checked={L.showRight} onChange={(v) => setLayout({ showRight: v })} /></Row>
            <Row label="Timeline"><Toggle checked={L.showTimeline} onChange={(v) => setLayout({ showTimeline: v })} /></Row>
            <Row label="Scopes toujours affichés"><Toggle checked={L.scopesPinned} onChange={(v) => setLayout({ scopesPinned: v })} /></Row>
            <Row label="Réglages placés à">
              <Segmented value={L.inspectorSide} options={[{ value: 'left', label: 'Gauche' }, { value: 'right', label: 'Droite' }]} onChange={(v) => setLayout({ inspectorSide: v })} />
            </Row>
            <h5>Timeline</h5>
            <Row label="Hauteur des pistes">
              <Segmented value={L.trackSize} options={[{ value: 'compact', label: 'Petites' }, { value: 'normal', label: 'Normales' }, { value: 'large', label: 'Grandes' }]} onChange={(v) => setLayout({ trackSize: v })} />
            </Row>
            <Row label="Vignettes des vidéos"><Toggle checked={L.clipThumbs} onChange={(v) => setLayout({ clipThumbs: v })} /></Row>
            <Row label="Formes d'onde du son"><Toggle checked={L.waveforms} onChange={(v) => setLayout({ waveforms: v })} /></Row>
            <h5>Apparence</h5>
            <Row label="Couleur d'accent">
              <div className="accents">
                {ACCENTS.map((c) => (
                  <button key={c} className={`accent ${L.accent === c ? 'active' : ''}`} style={{ background: c }} onClick={() => setLayout({ accent: c })} />
                ))}
              </div>
            </Row>
            <Row label="Fond de l'aperçu">
              <Segmented value={L.previewBg} options={[{ value: 'dark', label: 'Noir' }, { value: 'grey', label: 'Gris' }, { value: 'checker', label: 'Damier' }]} onChange={(v) => setLayout({ previewBg: v })} />
            </Row>
            <Row label="Mode tactile (gros boutons)">
              <Segmented value={L.touch} options={[{ value: 'auto', label: 'Auto' }, { value: 'on', label: 'Oui' }, { value: 'off', label: 'Non' }]} onChange={(v) => setLayout({ touch: v })} />
            </Row>
            <h5>Onglets de la bibliothèque</h5>
            <div className="tab-toggles">
              {TABS.map((t) => (
                <label key={t.id} className="pick">
                  <input
                    type="checkbox"
                    checked={!L.hiddenTabs.includes(t.id)}
                    onChange={(e) => setLayout({ hiddenTabs: e.target.checked ? L.hiddenTabs.filter((x) => x !== t.id) : [...L.hiddenTabs, t.id] })}
                  />
                  <span>{t.label}</span>
                </label>
              ))}
            </div>
            <h5>Mes dispositions</h5>
            <div className="save-row">
              <input className="text-input" placeholder="Nom (ex. « Montage iPad »)" value={name} onChange={(e) => setName(e.target.value)} />
              <button className="btn primary" onClick={() => { saveLayout(name); setName(''); }}>Enregistrer</button>
            </div>
            {saved.map((x) => (
              <div key={x.name} className="saved-layout">
                <button className="btn ghost" onClick={() => loadLayout(x.name)}>{x.name}</button>
                <button className="icon-btn tiny danger" onClick={() => deleteLayout(x.name)}><Trash2 size={12} /></button>
              </div>
            ))}
            <button className="btn ghost full" onClick={resetLayout}>Revenir à la disposition d'origine</button>
            <p className="hint">Tu peux aussi tirer les bords des panneaux pour changer leur largeur. Chaque appareil (PC, iPad) garde sa propre disposition.</p>
          </div>
        </>
      )}
    </div>
  );
}
