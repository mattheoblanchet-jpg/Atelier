// Ce que l'appli (fenêtre) a le droit de demander à l'application de bureau. Rien d'autre n'est exposé.

'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('atelierDesktop', {
  platform: process.platform,
  onCommand: (cb) => ipcRenderer.on('app:command', (_e, cmd) => cb(cmd)),
  onOpenFile: (cb) => ipcRenderer.on('app:open-file', (_e, f) => cb(f)),
  onFullscreen: (cb) => ipcRenderer.on('app:fullscreen', (_e, on) => cb(on)),
  onBeforeClose: (cb) =>
    ipcRenderer.on('app:before-close', async (_e, id) => {
      let r = null;
      try {
        r = await cb();
      } catch {
        /* on ferme quand même */
      }
      ipcRenderer.send('app:before-close-reply', id, r);
    }),
  ready: () => ipcRenderer.send('app:ready'),
  info: () => ipcRenderer.invoke('app:info'),
  chooseSavePath: (name, filters) => ipcRenderer.invoke('app:choose-save-path', name, filters),
  writeChunk: (path, data, append) => ipcRenderer.invoke('app:write-chunk', path, data, append),
  openProjectDialog: () => ipcRenderer.send('app:open-project-dialog'),
  showInFolder: (path) => ipcRenderer.send('app:show-in-folder', path),
  addRecent: (path) => ipcRenderer.send('app:add-recent', path),
  nativeEdit: (cmd) => ipcRenderer.send('app:native-edit', cmd),
  googleToken: (clientId, scope) => ipcRenderer.invoke('app:google-token', clientId, scope),
});
