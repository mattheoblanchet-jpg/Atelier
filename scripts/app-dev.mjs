// Lance la fenêtre de bureau sur le serveur de développement (npm run dev doit tourner à côté).
import { spawn } from 'node:child_process';
import electron from 'electron';

const url = process.env.ATELIER_DEV_URL || 'http://localhost:5173';
spawn(electron, ['.'], { stdio: 'inherit', env: { ...process.env, ATELIER_DEV_URL: url } }).on('exit', (c) => process.exit(c ?? 0));
