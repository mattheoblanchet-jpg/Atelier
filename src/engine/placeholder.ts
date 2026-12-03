// Case vide d'un modèle : un fond avec un « + » et la consigne (« Plan 2 · ton arrivée »).

const cache = new Map<string, { canvas: HTMLCanvasElement | OffscreenCanvas; key: string; w: number; h: number }>();

export function renderPlaceholder(id: string, label: string, duration: number, W: number, H: number) {
  const w = Math.max(64, Math.min(W, 1280));
  const h = Math.max(36, Math.round((w * H) / W));
  const key = `${label}|${duration.toFixed(2)}|${w}x${h}`;
  const old = cache.get(id);
  if (old && old.key === key) return old;
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = canvas.getContext('2d') as CanvasRenderingContext2D;
  const gr = g.createLinearGradient(0, 0, w, h);
  gr.addColorStop(0, '#26213a');
  gr.addColorStop(1, '#141826');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  const u = Math.min(w, h) / 100;
  g.setLineDash([u * 3, u * 2]);
  g.lineWidth = u * 0.8;
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.strokeRect(u * 4, u * 4, w - u * 8, h - u * 8);
  g.setLineDash([]);
  g.fillStyle = 'rgba(124,92,255,0.9)';
  g.beginPath();
  g.arc(w / 2, h / 2 - u * 8, u * 9, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#fff';
  g.lineWidth = u * 1.6;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(w / 2 - u * 4, h / 2 - u * 8);
  g.lineTo(w / 2 + u * 4, h / 2 - u * 8);
  g.moveTo(w / 2, h / 2 - u * 12);
  g.lineTo(w / 2, h / 2 - u * 4);
  g.stroke();
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `600 ${Math.round(u * 6)}px Inter, system-ui, sans-serif`;
  g.fillText(label, w / 2, h / 2 + u * 9, w - u * 12);
  g.fillStyle = 'rgba(255,255,255,0.6)';
  g.font = `${Math.round(u * 4.2)}px Inter, system-ui, sans-serif`;
  g.fillText(`${duration.toFixed(1).replace('.', ',')} s · glisse une vidéo ou une photo ici`, w / 2, h / 2 + u * 17, w - u * 12);
  const r = { canvas, key, w, h };
  cache.set(id, r);
  return r;
}
