// Atelier — application de bureau (Mac, Windows, Linux).
// La fenêtre affiche la même appli que la version web (dossier dist/), servie en local par le
// protocole app://atelier : rien ne passe par internet, et les projets restent sur l'ordinateur.

'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, shell, screen, session } = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

const isMac = process.platform === 'darwin';
const DIST = path.join(__dirname, '..', 'dist');
const ORIGIN = 'app://atelier';
// Pendant le développement : npm run dev, puis npm run app:dev
const DEV_URL = process.env.ATELIER_DEV_URL || '';
const YT_PORT = 47835;

app.setName('Atelier');
if (process.platform === 'win32') app.setAppUserModelId('com.atelier.montage');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } },
]);

/** @type {BrowserWindow | null} */
let win = null;
let rendererReady = false;
let allowClose = false;
let quitting = false;
/** Fichiers .atelier reçus avant que l'appli soit prête. */
const pendingFiles = [];
/** Chemins choisis par l'utilisateur dans une fenêtre d'enregistrement : seuls ceux-là peuvent être écrits. */
const writable = new Set();

// ---------- Fichiers servis à la fenêtre ----------

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

function serveApp(request) {
  const url = new URL(request.url);
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(DIST, rel));
  if (file !== DIST && !file.startsWith(DIST + path.sep)) return new Response('Interdit', { status: 403 });
  if (!fs.existsSync(file)) return new Response('Introuvable', { status: 404 });
  return net.fetch(pathToFileURL(file).toString()).then(
    (res) =>
      new Response(res.body, {
        status: res.status,
        headers: { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' },
      }),
  );
}

// ---------- Fenêtre ----------

const stateFile = () => path.join(app.getPath('userData'), 'fenetre.json');

function loadWindowState() {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    const visible = screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return s.x < a.x + a.width - 100 && s.x + s.width > a.x + 100 && s.y < a.y + a.height - 100 && s.y + s.height > a.y;
    });
    return visible ? s : { width: s.width, height: s.height, maximized: s.maximized };
  } catch {
    const a = screen.getPrimaryDisplay().workAreaSize;
    return { width: Math.min(1600, a.width), height: Math.min(1000, a.height), maximized: a.width < 1500 };
  }
}

function saveWindowState() {
  if (!win || win.isDestroyed()) return;
  const b = win.getNormalBounds();
  try {
    fs.writeFileSync(stateFile(), JSON.stringify({ ...b, maximized: win.isMaximized() }));
  } catch {
    /* pas grave */
  }
}

function createWindow() {
  const st = loadWindowState();
  rendererReady = false;
  allowClose = false;
  win = new BrowserWindow({
    x: st.x,
    y: st.y,
    width: st.width || 1440,
    height: st.height || 900,
    minWidth: 900,
    minHeight: 560,
    show: false,
    title: 'Atelier',
    backgroundColor: '#0d0e12',
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: isMac ? { x: 14, y: 16 } : undefined,
    icon: isMac ? undefined : path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      // Les exports continuent à pleine vitesse même quand la fenêtre est en arrière-plan.
      backgroundThrottling: false,
    },
  });
  if (st.maximized) win.maximize();
  win.once('ready-to-show', () => win && win.show());
  win.loadURL(DEV_URL || `${ORIGIN}/index.html`);

  // Les liens externes (aide, Freesound, YouTube…) s'ouvrent dans le navigateur habituel.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith(ORIGIN) || (DEV_URL && url.startsWith(DEV_URL))) return;
    e.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });

  win.on('enter-full-screen', () => win && win.webContents.send('app:fullscreen', true));
  win.on('leave-full-screen', () => win && win.webContents.send('app:fullscreen', false));
  win.on('resize', debounce(saveWindowState, 400));
  win.on('move', debounce(saveWindowState, 400));

  // Avant de fermer : le projet est enregistré, et on prévient si un export tourne encore.
  win.on('close', (e) => {
    saveWindowState();
    if (allowClose) return;
    e.preventDefault();
    confirmClose();
  });
  win.on('closed', () => {
    win = null;
  });
}

function debounce(fn, ms) {
  let t = null;
  return () => {
    clearTimeout(t);
    t = setTimeout(fn, ms);
  };
}

let closing = false;
async function confirmClose() {
  if (!win || closing) return;
  closing = true;
  try {
    const res = rendererReady ? await askRenderer('app:before-close', 5000) : null;
    if (res && res.busy && win) {
      const choice = dialog.showMessageBoxSync(win, {
        type: 'warning',
        buttons: ['Continuer le travail', 'Quitter quand même'],
        defaultId: 0,
        cancelId: 0,
        message: `${res.busy} est en cours.`,
        detail: 'Si tu quittes maintenant, il sera interrompu. Ton projet, lui, est enregistré.',
      });
      if (choice === 0) {
        quitting = false;
        return;
      }
    }
    allowClose = true;
    if (win) win.close();
    if (quitting) app.quit();
  } finally {
    closing = false;
  }
}

let askId = 0;
function askRenderer(channel, timeout) {
  return new Promise((resolve) => {
    if (!win) return resolve(null);
    const id = ++askId;
    const done = (_e, rid, value) => {
      if (rid !== id) return;
      clearTimeout(timer);
      ipcMain.removeListener(channel + '-reply', done);
      resolve(value);
    };
    const timer = setTimeout(() => {
      ipcMain.removeListener(channel + '-reply', done);
      resolve(null);
    }, timeout);
    ipcMain.on(channel + '-reply', done);
    win.webContents.send(channel, id);
  });
}

// ---------- Fichiers .atelier ----------

function isProjectFile(p) {
  return typeof p === 'string' && /\.(atelier|zip)$/i.test(p) && fs.existsSync(p);
}

async function openPath(p) {
  if (!win || !rendererReady) {
    pendingFiles.push(p);
    if (!win && app.isReady()) createWindow();
    return;
  }
  try {
    const data = await fsp.readFile(p);
    win.webContents.send('app:open-file', { name: path.basename(p), path: p, data });
    app.addRecentDocument(p);
    if (win.isMinimized()) win.restore();
    win.focus();
  } catch (e) {
    dialog.showErrorBox('Impossible d’ouvrir le fichier', `${p}\n\n${e.message}`);
  }
}

async function openProjectDialog() {
  if (!win) return;
  const r = await dialog.showOpenDialog(win, {
    title: 'Ouvrir un projet',
    properties: ['openFile'],
    filters: [{ name: 'Projets Atelier', extensions: ['atelier', 'zip'] }],
  });
  if (!r.canceled && r.filePaths[0]) openPath(r.filePaths[0]);
}

// ---------- Connexion Google (envoi YouTube) ----------
// Google refuse les connexions dans une fenêtre intégrée : on ouvre le navigateur habituel, qui
// revient sur une petite page locale (http://localhost:47835/youtube) avec le jeton d'accès.

const RETURN_PAGE = `<!doctype html><html lang="fr"><meta charset="utf-8"><title>Atelier</title>
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0d0e12;color:#e9eaf0;font:17px system-ui,sans-serif">
<p id="m">Connexion…</p>
<script>
const p = new URLSearchParams(location.hash.slice(1) || location.search.slice(1));
history.replaceState(null, '', '/youtube');
fetch('/done?' + p.toString()).then(() => {
  document.getElementById('m').textContent = p.get('access_token')
    ? 'C’est bon ! Tu peux fermer cet onglet et revenir dans Atelier.'
    : 'Connexion annulée. Tu peux fermer cet onglet.';
});
</script></body></html>`;

let googlePending = null;

function googleToken(clientId, scope) {
  if (typeof clientId !== 'string' || !/^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId.trim())) {
    return Promise.reject(new Error('ID client Google invalide (il se termine par .apps.googleusercontent.com).'));
  }
  if (googlePending) googlePending('Nouvelle tentative de connexion.');
  const state = crypto.randomBytes(16).toString('hex');
  const redirect = `http://localhost:${YT_PORT}/youtube`;
  return new Promise((resolve, reject) => {
    const servers = [];
    let finished = false;
    const finish = (err, token) => {
      if (finished) return;
      finished = true;
      googlePending = null;
      clearTimeout(timer);
      for (const s of servers) s.close();
      if (win) {
        if (win.isMinimized()) win.restore();
        win.focus();
      }
      if (err) reject(new Error(err));
      else resolve(token);
    };
    googlePending = finish;
    const timer = setTimeout(() => finish('La connexion à Google n’a pas abouti (délai dépassé).'), 5 * 60 * 1000);
    const handler = (req, res) => {
      const u = new URL(req.url || '/', redirect);
      if (u.pathname === '/youtube') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(RETURN_PAGE);
        return;
      }
      if (u.pathname === '/done') {
        const q = u.searchParams;
        if (q.get('state') !== state) {
          res.writeHead(400);
          res.end();
          return;
        }
        res.writeHead(204);
        res.end();
        const token = q.get('access_token');
        finish(token ? null : `Connexion refusée par Google (${q.get('error') || 'annulée'}).`, token);
        return;
      }
      res.writeHead(404);
      res.end();
    };
    let started = 0;
    let failed = 0;
    const onListening = () => {
      started++;
      if (started > 1) return;
      const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      auth.search = new URLSearchParams({
        client_id: clientId.trim(),
        redirect_uri: redirect,
        response_type: 'token',
        scope,
        state,
        include_granted_scopes: 'true',
        prompt: 'select_account',
      }).toString();
      shell.openExternal(auth.toString());
    };
    for (const host of ['127.0.0.1', '::1']) {
      const s = http.createServer(handler);
      s.on('error', (e) => {
        failed++;
        if (failed === 2 || (host === '127.0.0.1' && e.code === 'EADDRINUSE')) {
          finish(e.code === 'EADDRINUSE' ? `Le port ${YT_PORT} est déjà utilisé par un autre logiciel.` : `Connexion impossible : ${e.message}`);
        }
      });
      s.listen(YT_PORT, host, onListening);
      servers.push(s);
    }
  });
}

// ---------- Menus ----------

function buildMenu() {
  const send = (cmd) => () => win && win.webContents.send('app:command', cmd);
  // Le raccourci clavier est déjà géré par l'appli : le menu ne réagit qu'au clic.
  const onClick = (cmd) => (_item, _w, ev) => {
    if (!ev || !ev.triggeredByAccelerator) send(cmd)();
  };
  // Couper / copier / coller : au clavier, comportement natif (champs de texte) ; au clic, l'appli décide.
  const edit = (cmd) => (_item, _w, ev) => {
    if (!win) return;
    if (ev && ev.triggeredByAccelerator) win.webContents[cmd]();
    else send(cmd)();
  };
  const about = () =>
    dialog.showMessageBox(win, {
      type: 'info',
      title: 'À propos d’Atelier',
      message: `Atelier ${app.getVersion()}`,
      detail: 'Logiciel de montage vidéo personnel.\nTes vidéos restent sur ton ordinateur.',
    });

  /** @type {Electron.MenuItemConstructorOptions[]} */
  const template = [
    ...(isMac
      ? [
          {
            label: 'Atelier',
            submenu: [
              { role: 'about', label: 'À propos d’Atelier' },
              { type: 'separator' },
              { role: 'services', label: 'Services' },
              { type: 'separator' },
              { role: 'hide', label: 'Masquer Atelier' },
              { role: 'hideOthers', label: 'Masquer les autres' },
              { role: 'unhide', label: 'Tout afficher' },
              { type: 'separator' },
              { role: 'quit', label: 'Quitter Atelier' },
            ],
          },
        ]
      : []),
    {
      label: 'Fichier',
      submenu: [
        { label: 'Nouveau projet', accelerator: 'CmdOrCtrl+N', click: send('new-project') },
        { label: 'Ouvrir un fichier projet…', accelerator: 'CmdOrCtrl+O', click: () => openProjectDialog() },
        ...(isMac ? [{ role: 'recentDocuments', label: 'Ouvrir un projet récent', submenu: [{ role: 'clearRecentDocuments', label: 'Effacer le menu' }] }] : []),
        { type: 'separator' },
        { label: 'Enregistrer', accelerator: 'CmdOrCtrl+S', click: send('save') },
        { label: 'Enregistrer une copie (.atelier)…', accelerator: 'Shift+CmdOrCtrl+S', click: send('save-copy') },
        { label: 'Enregistrer une copie avec les médias…', click: send('save-copy-media') },
        { type: 'separator' },
        { label: 'Importer des médias…', accelerator: 'CmdOrCtrl+I', click: send('import') },
        { label: 'Retrouver les médias manquants…', click: send('relink') },
        { type: 'separator' },
        { label: 'Exporter la vidéo…', accelerator: 'CmdOrCtrl+E', click: onClick('export') },
        ...(isMac ? [] : [{ type: 'separator' }, { role: 'quit', label: 'Quitter' }]),
      ],
    },
    {
      label: 'Édition',
      submenu: [
        { label: 'Annuler', accelerator: 'CmdOrCtrl+Z', click: edit('undo') },
        { label: 'Rétablir', accelerator: isMac ? 'Shift+Cmd+Z' : 'Ctrl+Y', click: edit('redo') },
        { type: 'separator' },
        { label: 'Couper', accelerator: 'CmdOrCtrl+X', click: edit('cut') },
        { label: 'Copier', accelerator: 'CmdOrCtrl+C', click: edit('copy') },
        { label: 'Coller', accelerator: 'CmdOrCtrl+V', click: edit('paste') },
        { label: 'Dupliquer', accelerator: 'CmdOrCtrl+D', click: onClick('duplicate') },
        { label: 'Tout sélectionner', accelerator: 'CmdOrCtrl+A', click: edit('selectAll') },
        { type: 'separator' },
        { label: 'Couper le clip au curseur', accelerator: 'CmdOrCtrl+B', click: onClick('split') },
        { label: 'Grouper', accelerator: 'CmdOrCtrl+G', click: onClick('group') },
        { label: 'Dégrouper', accelerator: 'Shift+CmdOrCtrl+G', click: onClick('ungroup') },
        { type: 'separator' },
        { label: 'Raccourcis clavier…', click: send('shortcuts') },
      ],
    },
    {
      label: 'Affichage',
      submenu: [
        { label: 'Assistant IA', accelerator: 'CmdOrCtrl+K', click: onClick('assistant') },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Taille normale de l’interface' },
        { role: 'zoomIn', label: 'Agrandir l’interface' },
        { role: 'zoomOut', label: 'Réduire l’interface' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Plein écran' },
      ],
    },
    ...(isMac ? [{ role: 'windowMenu', label: 'Fenêtre' }] : []),
    {
      role: 'help',
      label: 'Aide',
      submenu: [
        { label: 'Visite guidée', click: send('tour') },
        { label: 'Raccourcis clavier', click: send('shortcuts') },
        ...(isMac ? [] : [{ label: 'À propos d’Atelier', click: about }]),
        { type: 'separator' },
        { role: 'reload', label: 'Recharger la fenêtre' },
        { role: 'toggleDevTools', label: 'Outils de diagnostic' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- Échanges avec la fenêtre ----------

function registerIpc() {
  ipcMain.on('app:ready', () => {
    rendererReady = true;
    for (const p of pendingFiles.splice(0)) openPath(p);
  });
  ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, arch: process.arch }));
  ipcMain.on('app:open-project-dialog', () => openProjectDialog());
  ipcMain.on('app:native-edit', (_e, cmd) => {
    if (win && ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'].includes(cmd)) win.webContents[cmd]();
  });
  ipcMain.on('app:show-in-folder', (_e, p) => {
    if (typeof p === 'string' && writable.has(p)) shell.showItemInFolder(p);
  });
  ipcMain.on('app:add-recent', (_e, p) => {
    if (typeof p === 'string' && fs.existsSync(p)) app.addRecentDocument(p);
  });
  ipcMain.handle('app:choose-save-path', async (_e, name, filters) => {
    if (!win) return null;
    const r = await dialog.showSaveDialog(win, {
      title: 'Enregistrer',
      defaultPath: path.join(app.getPath('documents'), path.basename(String(name || 'projet.atelier'))),
      filters: Array.isArray(filters) ? filters : undefined,
    });
    if (r.canceled || !r.filePath) return null;
    writable.add(r.filePath);
    return r.filePath;
  });
  ipcMain.handle('app:write-chunk', async (_e, p, data, append) => {
    if (typeof p !== 'string' || !writable.has(p)) throw new Error('Emplacement non autorisé.');
    const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    if (append) await fsp.appendFile(p, buf);
    else await fsp.writeFile(p, buf);
  });
  ipcMain.handle('app:google-token', (_e, clientId, scope) => googleToken(clientId, String(scope || '')));
}

// ---------- Démarrage ----------

// macOS : fichier glissé sur l'icône ou ouvert par double-clic (peut arriver avant « ready »).
app.on('open-file', (e, p) => {
  e.preventDefault();
  if (isProjectFile(p)) openPath(p);
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const p = argv.slice(1).find(isProjectFile);
    if (p) openPath(p);
    else if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    protocol.handle('app', serveApp);
    // Enregistrements « classiques » (sous-titres, export sans accès direct au disque) : dossier conseillé.
    session.defaultSession.on('will-download', (_e, item) => {
      const name = item.getFilename();
      const folder = /\.(mp4|webm|mov|mkv)$/i.test(name) ? app.getPath('videos') : app.getPath('downloads');
      item.setSaveDialogOptions({ title: 'Enregistrer', defaultPath: path.join(folder, name) });
    });
    registerIpc();
    buildMenu();
    if (isMac) app.setAboutPanelOptions({ applicationName: 'Atelier', applicationVersion: app.getVersion(), copyright: 'Logiciel de montage vidéo personnel' });
    createWindow();
    const p = process.argv.slice(1).find(isProjectFile);
    if (p) openPath(p);
    app.on('activate', () => {
      if (!win) createWindow();
    });
  });

  app.on('before-quit', () => {
    quitting = true;
  });

  app.on('window-all-closed', () => {
    if (!isMac || quitting) app.quit();
  });
}
