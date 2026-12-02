// Copie les fichiers WebAssembly de MediaPipe (détourage, visages) dans public/ avant le lancement ou la compilation.
import { cpSync, existsSync, mkdirSync } from 'node:fs';

const from = 'node_modules/@mediapipe/tasks-vision/wasm';
const to = 'public/mediapipe';
if (existsSync(from)) {
  mkdirSync(to, { recursive: true });
  cpSync(from, to, { recursive: true });
  console.log('MediaPipe copié dans public/mediapipe');
}
