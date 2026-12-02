// Visite guidée de l'interface (affichée au premier lancement, relançable avec le bouton « ? »).

import { useLayoutEffect, useState } from 'react';
import { useEditor } from '../state/store';

const STEPS = [
  { sel: '.left', title: 'Tes médias et bibliothèques', text: "Importe tes vidéos, photos et sons (ou glisse-les n'importe où). Les onglets donnent accès aux textes, stickers, effets, filtres, transitions et modèles." },
  { sel: '.preview', title: 'L’aperçu', text: "Lecture avec la barre Espace. Sélectionne un élément puis glisse-le pour le déplacer, molette pour le zoomer. « Scopes » affiche les mesures de l'image." },
  { sel: '.inspector', title: 'Les réglages', text: "Tout ce qui concerne le clip sélectionné : image, couleur (roues, courbes, LUT), effets, IA, animation, son. Le losange ◆ crée une image clé." },
  { sel: '.timeline', title: 'La timeline', text: 'Glisse tes clips, rogne leurs bords, coupe avec S. Alt + glisser décale le contenu, un cadre de sélection prend plusieurs clips. Le bouton aimant à lignes active le mode magnétique.' },
  { sel: '.ai-btn', title: "L'assistant IA", text: "Décris ce que tu veux (« coupe les blancs et ajoute des sous-titres jaunes ») : il fait le montage et tu peux tout annuler d'un clic." },
  { sel: '.topbar .btn.primary', title: 'Exporter', text: 'Jusqu’en 8K, en MP4 ou WebM, avec des préréglages YouTube / TikTok / Instagram et l’envoi direct sur YouTube.' },
];

export function Tour() {
  const step = useEditor((s) => s.tourStep);
  const [rect, setRect] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    if (step === null) return;
    const el = document.querySelector(STEPS[step]?.sel ?? '');
    setRect(el ? el.getBoundingClientRect() : null);
  }, [step]);
  if (step === null || !STEPS[step]) return null;
  const s = STEPS[step];
  const end = () => {
    useEditor.setState({ tourStep: null });
    try {
      localStorage.setItem('atelier.tour.done', '1');
    } catch {
      /* rien */
    }
  };
  const pad = 6;
  const r = rect ?? new DOMRect(window.innerWidth / 2 - 150, window.innerHeight / 2 - 60, 300, 120);
  const below = r.bottom + 190 < window.innerHeight;
  const left = Math.min(window.innerWidth - 340, Math.max(16, r.left + r.width / 2 - 160));
  return (
    <div className="tour">
      <div className="tour-hole" style={{ left: r.left - pad, top: r.top - pad, width: r.width + pad * 2, height: r.height + pad * 2 }} />
      <div className="tour-card" style={{ left, top: below ? r.bottom + 14 : Math.max(16, r.top - 190) }}>
        <small>{step + 1} / {STEPS.length}</small>
        <strong>{s.title}</strong>
        <p>{s.text}</p>
        <div className="tour-btns">
          <button className="btn ghost" onClick={end}>Passer</button>
          {step > 0 && <button className="btn ghost" onClick={() => useEditor.setState({ tourStep: step - 1 })}>Précédent</button>}
          <button className="btn primary" onClick={() => (step + 1 < STEPS.length ? useEditor.setState({ tourStep: step + 1 }) : end())}>
            {step + 1 < STEPS.length ? 'Suivant' : "C'est parti !"}
          </button>
        </div>
      </div>
    </div>
  );
}
