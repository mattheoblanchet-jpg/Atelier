// Réglage des raccourcis clavier.

import { useEffect, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { useEditor } from '../state/store';
import { SHORTCUTS, bindingsFor, comboOf, prettyCombo, setBinding, useShortcutMap } from '../state/shortcuts';

export function ShortcutsDialog() {
  useShortcutMap((s) => s.custom);
  const [editing, setEditing] = useState<string | null>(null);
  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (['Shift', 'Control', 'Meta', 'Alt'].includes(e.key)) return;
      if (e.key === 'Escape') {
        setEditing(null);
        return;
      }
      setBinding(editing, [comboOf(e)]);
      setEditing(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [editing]);
  const close = () => useEditor.setState({ shortcutsOpen: false });
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal wide">
        <div className="modal-head">
          <h3>Raccourcis clavier</h3>
          <button className="icon-btn" onClick={close}><X size={18} /></button>
        </div>
        <div className="modal-body shortcuts-list">
          <p className="hint">Clique sur un raccourci puis appuie sur la nouvelle combinaison (Échap pour annuler).</p>
          {SHORTCUTS.map((s) => {
            const custom = useShortcutMap.getState().custom[s.id];
            return (
              <div key={s.id} className="shortcut-row">
                <span>{s.label}</span>
                <button className={`chip ${editing === s.id ? 'active' : ''}`} onClick={() => setEditing(s.id)}>
                  {editing === s.id ? 'Appuie sur une touche…' : bindingsFor(s.id).map(prettyCombo).join('  ou  ')}
                </button>
                {custom && <button className="icon-btn tiny" title="Revenir au raccourci d'origine" onClick={() => setBinding(s.id, null)}><RotateCcw size={12} /></button>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
