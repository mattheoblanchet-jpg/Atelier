// État global du stylet (Apple Pencil ou autre) : sert au rejet de la paume
// et à adapter l'interface dès qu'un stylet est utilisé.

import { create } from 'zustand';

export const usePen = create<{ seen: boolean; down: boolean; pressure: boolean }>(() => ({
  seen: false,
  down: false,
  /** Le stylet transmet une vraie pression (Pencil 1re/2e gén., Pro). */
  pressure: false,
}));

let installed = false;

export function installPenTracking() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const onDown = (e: PointerEvent) => {
    if (e.pointerType !== 'pen') return;
    const st = usePen.getState();
    const real = e.pressure > 0 && e.pressure !== 0.5 && e.pressure !== 1;
    if (!st.seen || !st.down || (real && !st.pressure)) usePen.setState({ seen: true, down: true, pressure: st.pressure || real });
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'pen' || !usePen.getState().down) return;
    if (!usePen.getState().pressure && e.pressure > 0 && e.pressure !== 0.5 && e.pressure !== 1) usePen.setState({ pressure: true });
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerType === 'pen' && usePen.getState().down) usePen.setState({ down: false });
  };
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onUp, true);
}

/** Vrai si un contact au doigt doit être ignoré (paume posée pendant que le stylet écrit). */
export const isPalm = (e: { pointerType: string }) => e.pointerType === 'touch' && usePen.getState().down;

/** Le stylet touche-t-il l'écran dans cet événement tactile (Safari iPad) ? */
export const touchIsStylus = (e: TouchEvent) =>
  Array.from(e.changedTouches).some((t) => (t as Touch & { touchType?: string }).touchType === 'stylus');
