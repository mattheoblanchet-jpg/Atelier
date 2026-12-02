// Outils de mesure de l'image (comme DaVinci) : histogramme, forme d'onde, vecteurscope.

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Segmented } from './controls';

type Kind = 'histogram' | 'waveform' | 'vector';

export function Scopes({ source, onClose }: { source: () => HTMLCanvasElement | null; onClose: () => void }) {
  const [kind, setKind] = useState<Kind>('waveform');
  const out = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const sample = document.createElement('canvas');
    sample.width = 192;
    sample.height = 108;
    const sg = sample.getContext('2d', { willReadFrequently: true })!;
    let timer = 0;
    const draw = () => {
      const src = source();
      const c = out.current;
      if (src && c && src.width > 2) {
        sg.drawImage(src, 0, 0, sample.width, sample.height);
        const d = sg.getImageData(0, 0, sample.width, sample.height).data;
        const g = c.getContext('2d')!;
        const W = c.width;
        const H = c.height;
        g.fillStyle = '#0b0c10';
        g.fillRect(0, 0, W, H);
        g.globalCompositeOperation = 'lighter';
        if (kind === 'histogram') {
          const bins = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
          for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) bins[k][d[i + k]]++;
          const max = Math.max(...bins.flatMap((b) => Array.from(b).slice(2, 254)), 1);
          ['rgba(255,80,80,.75)', 'rgba(80,220,120,.75)', 'rgba(90,150,255,.75)'].forEach((col, k) => {
            g.fillStyle = col;
            g.beginPath();
            g.moveTo(0, H);
            for (let i = 0; i < 256; i++) g.lineTo((i / 255) * W, H - Math.min(1, bins[k][i] / max) * H);
            g.lineTo(W, H);
            g.fill();
          });
        } else if (kind === 'waveform') {
          // Chaque colonne de l'image : la luminosité de ses pixels, de 0 (bas) à 100 % (haut).
          g.fillStyle = 'rgba(120,255,160,0.12)';
          for (let x = 0; x < sample.width; x++) {
            for (let y = 0; y < sample.height; y++) {
              const i = (y * sample.width + x) * 4;
              const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
              g.fillRect((x / sample.width) * W, H - l * H, W / sample.width + 0.5, 1.5);
            }
          }
          g.globalCompositeOperation = 'source-over';
          g.strokeStyle = 'rgba(255,255,255,.15)';
          for (const v of [0.25, 0.5, 0.75]) {
            g.beginPath();
            g.moveTo(0, H - v * H);
            g.lineTo(W, H - v * H);
            g.stroke();
          }
        } else {
          // Vecteurscope : teinte (angle) et saturation (distance au centre).
          const cx = W / 2;
          const cy = H / 2;
          const R = Math.min(W, H) / 2 - 4;
          g.globalCompositeOperation = 'source-over';
          g.strokeStyle = 'rgba(255,255,255,.18)';
          g.beginPath();
          g.arc(cx, cy, R, 0, Math.PI * 2);
          g.stroke();
          // Ligne des tons chair.
          g.beginPath();
          g.moveTo(cx, cy);
          g.lineTo(cx + Math.cos((-123 * Math.PI) / 180) * R, cy + Math.sin((-123 * Math.PI) / 180) * R);
          g.stroke();
          g.globalCompositeOperation = 'lighter';
          for (let i = 0; i < d.length; i += 4) {
            const r = d[i] / 255;
            const gg = d[i + 1] / 255;
            const b = d[i + 2] / 255;
            const cb = -0.1687 * r - 0.3313 * gg + 0.5 * b;
            const cr = 0.5 * r - 0.4187 * gg - 0.0813 * b;
            g.fillStyle = `rgba(${d[i]},${d[i + 1]},${d[i + 2]},0.35)`;
            g.fillRect(cx + cb * 2 * R, cy - cr * 2 * R, 1.5, 1.5);
          }
        }
        g.globalCompositeOperation = 'source-over';
      }
      timer = window.setTimeout(() => requestAnimationFrame(draw), 160);
    };
    draw();
    return () => clearTimeout(timer);
  }, [kind, source]);
  return (
    <div className="scopes">
      <div className="scopes-head">
        <Segmented value={kind} options={[{ value: 'waveform', label: "Forme d'onde" }, { value: 'histogram', label: 'Histogramme' }, { value: 'vector', label: 'Vecteurs' }]} onChange={setKind} />
        <button className="icon-btn tiny" onClick={onClose}><X size={13} /></button>
      </div>
      <canvas ref={out} width={320} height={160} />
    </div>
  );
}
