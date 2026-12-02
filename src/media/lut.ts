// Lecture des LUT 3D au format .cube (Adobe / Resolve).

export interface Lut {
  size: number;
  data: Float32Array;
}

export function parseCube(text: string): Lut {
  let size = 0;
  let min = [0, 0, 0];
  let max = [1, 1, 1];
  const values: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    const key = parts[0].toUpperCase();
    if (key === 'LUT_3D_SIZE') size = parseInt(parts[1], 10);
    else if (key === 'DOMAIN_MIN') min = parts.slice(1, 4).map(Number);
    else if (key === 'DOMAIN_MAX') max = parts.slice(1, 4).map(Number);
    else if (/^[-+.\d]/.test(parts[0]) && parts.length >= 3) {
      for (let i = 0; i < 3; i++) values.push((Number(parts[i]) - min[i]) / (max[i] - min[i] || 1));
    }
  }
  if (!size || values.length < size * size * size * 3) {
    throw new Error('Fichier .cube invalide (seules les LUT 3D sont prises en charge).');
  }
  return { size, data: new Float32Array(values.slice(0, size * size * size * 3)) };
}
