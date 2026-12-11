const { app, BrowserWindow, Menu, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

/* Réglages de l'application (accélération graphique) — lus avant le démarrage */
const cfgPath = path.join(app.getPath('userData'), 'settings.json');
let cfg = {};
try { cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch (e) {}
const saveCfg = () => { try { fs.mkdirSync(path.dirname(cfgPath), { recursive: true }); fs.writeFileSync(cfgPath, JSON.stringify(cfg)); } catch (e) {} };
// Sur un vieux PC (pilotes graphiques anciens), désactiver le GPU évite écrans noirs et plantages
if (cfg.noGpu || process.argv.includes('--no-gpu')) app.disableHardwareAcceleration();
// Moins de processus d'arrière-plan inutiles
app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess,MediaRouter');

function createWindow() {
  const win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 1000, minHeight: 640,
    backgroundColor: '#0f1012', title: 'Laser Studio', show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, v8CacheOptions: 'bypassHeatCheck' },
  });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  win.once('ready-to-show', () => win.show());
  // Liens externes → navigateur par défaut
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); shell.openExternal(url); } });
  // Téléchargements (exports) : toujours demander où enregistrer
  win.webContents.session.on('will-download', (_e, item) => {
    item.setSaveDialogOptions({ title: 'Enregistrer', defaultPath: path.join(app.getPath('documents'), item.getFilename()) });
  });
}

const isMac = process.platform === 'darwin';
const template = [
  ...(isMac ? [{ label: 'Laser Studio', submenu: [{ role: 'about', label: 'À propos de Laser Studio' }, { type: 'separator' }, { role: 'hide', label: 'Masquer' }, { role: 'hideOthers', label: 'Masquer les autres' }, { type: 'separator' }, { role: 'quit', label: 'Quitter' }] }] : []),
  { label: 'Fichier', submenu: [isMac ? { role: 'close', label: 'Fermer la fenêtre' } : { role: 'quit', label: 'Quitter' }] },
  { label: 'Édition', submenu: [{ role: 'undo', label: 'Annuler' }, { role: 'redo', label: 'Rétablir' }, { type: 'separator' }, { role: 'cut', label: 'Couper' }, { role: 'copy', label: 'Copier' }, { role: 'paste', label: 'Coller' }, { role: 'selectAll', label: 'Tout sélectionner' }] },
  { label: 'Affichage', submenu: [{ role: 'reload', label: 'Recharger' }, { role: 'toggleDevTools', label: 'Outils de développement' }, { type: 'separator' }, { role: 'resetZoom', label: 'Taille réelle' }, { role: 'zoomIn', label: 'Agrandir' }, { role: 'zoomOut', label: 'Réduire' }, { type: 'separator' }, { role: 'togglefullscreen', label: 'Plein écran' }, { type: 'separator' },
    { label: 'Accélération graphique (GPU)', type: 'checkbox', checked: !cfg.noGpu, click: async (item) => {
      cfg.noGpu = !item.checked; saveCfg();
      const r = await dialog.showMessageBox({ type: 'question', buttons: ['Redémarrer maintenant', 'Plus tard'], defaultId: 0, message: 'Redémarrer Laser Studio pour appliquer ce réglage ?', detail: 'Désactivez l\'accélération graphique si l\'affichage est noir, clignote ou plante sur un ancien PC.' });
      if (r.response === 0) { app.relaunch(); app.exit(0); }
    } }] },
];

app.whenReady().then(() => {
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (!isMac) app.quit(); });
