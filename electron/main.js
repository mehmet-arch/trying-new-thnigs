import { app, BrowserWindow, dialog, ipcMain, Menu, net, shell } from 'electron';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server.js';
import { setHttpFetcher } from '../src/isbnService.js';

const require = createRequire(import.meta.url);
const { autoUpdater } = require('electron-updater');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow = null;
let httpServer = null;
let database = null;
let dbFilePath = '';
let updateState = {
  status: 'idle',
  version: app.getVersion(),
  availableVersion: null,
  percent: 0,
  message: '',
  detail: '',
};

// Prevent opening multiple conflicting instances on the same school PC
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function broadcastUpdateStatus(patch) {
  updateState = { ...updateState, ...patch };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:status', updateState);
  }
}

function formatUpdaterError(err) {
  const raw = String(err?.message || err || '');
  if (/404|cannot find latest\.yml|not found/i.test(raw)) {
    return {
      message:
        'Güncelleme dosyasına ulaşılamadı (HTTP 404). GitHub deposu hâlâ "Private" (Gizli) ise otomatik güncelleme çalışmaz; depoyu "Public" (Herkese Açık) yapın.',
      detail: raw,
    };
  }
  if (/enotfound|err_internet_disconnected|err_name_not_resolved/i.test(raw)) {
    return {
      message: 'İnternet bağlantısı kurulamadı. Bilgisayarın ağ bağlantısını veya okul güvenlik duvarını kontrol edin.',
      detail: raw,
    };
  }
  return {
    message: 'Güncelleme kontrolü başarısız oldu.',
    detail: raw,
  };
}

function configureAutoUpdater() {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('checking-for-update', () => {
    broadcastUpdateStatus({
      status: 'checking',
      message: 'Yeni güncellemeler kontrol ediliyor...',
      detail: '',
    });
  });

  autoUpdater.on('update-available', (info) => {
    broadcastUpdateStatus({
      status: 'available',
      availableVersion: info?.version || '',
      percent: 0,
      message: `Yeni sürüm mevcut: v${info?.version || ''}. İndirmek için tıklayın.`,
      detail: '',
    });
  });

  autoUpdater.on('update-not-available', () => {
    broadcastUpdateStatus({
      status: 'not-available',
      availableVersion: null,
      percent: 0,
      message: `Uygulama güncel (v${app.getVersion()}).`,
      detail: '',
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    const pct = Math.round(progress?.percent || 0);
    broadcastUpdateStatus({
      status: 'downloading',
      percent: pct,
      message: `Güncelleme indiriliyor... %${pct}`,
      detail: '',
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    broadcastUpdateStatus({
      status: 'downloaded',
      availableVersion: info?.version || updateState.availableVersion,
      percent: 100,
      message: `v${info?.version || ''} indirildi. Kurmak için uygulamayı yeniden başlatın.`,
      detail: '',
    });
  });

  autoUpdater.on('error', (err) => {
    const formatted = formatUpdaterError(err);
    broadcastUpdateStatus({
      status: 'error',
      message: formatted.message,
      detail: formatted.detail,
    });
  });
}

function registerIpcHandlers() {
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    dbPath: dbFilePath,
    isPackaged: app.isPackaged,
    platform: process.platform,
    updateState,
  }));

  ipcMain.handle('app:open-data-folder', async () => {
    if (dbFilePath) {
      await shell.showItemInFolder(dbFilePath);
      return true;
    }
    return false;
  });

  ipcMain.handle('updater:check', async () => {
    if (!app.isPackaged) {
      broadcastUpdateStatus({
        status: 'dev',
        message: 'Otomatik güncelleme yalnızca kurulu .exe sürümünde çalışır.',
        detail: '',
      });
      return updateState;
    }
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      const formatted = formatUpdaterError(err);
      broadcastUpdateStatus({
        status: 'error',
        message: formatted.message,
        detail: formatted.detail,
      });
    }
    return updateState;
  });

  ipcMain.handle('updater:download', async () => {
    if (!app.isPackaged) return updateState;
    try {
      broadcastUpdateStatus({
        status: 'downloading',
        percent: 0,
        message: 'Güncelleme indiriliyor...',
        detail: '',
      });
      await autoUpdater.downloadUpdate();
    } catch (err) {
      const formatted = formatUpdaterError(err);
      broadcastUpdateStatus({
        status: 'error',
        message: 'Güncelleme indirilemedi: ' + formatted.message,
        detail: formatted.detail,
      });
    }
    return updateState;
  });

  ipcMain.handle('updater:install', () => {
    if (!app.isPackaged) return false;
    // Close local HTTP server and SQLite cleanly before restarting into installer
    try {
      if (httpServer) httpServer.close();
      if (database) database.close();
    } catch {
      // ignore cleanup errors on quit
    }
    autoUpdater.quitAndInstall(false, true);
    return true;
  });
}

async function startEmbeddedServer() {
  // Use Chromium's native Windows network stack (supports Windows system proxy,
  // VPN, MEB/antivirus Root CA certificates, and Chrome TLS/IPv4 fallback!)
  setHttpFetcher((url, options) => net.fetch(url, options));

  // Store SQLite DB in userData (AppData\Roaming\...) so .exe updates NEVER erase school data!
  dbFilePath = path.join(app.getPath('userData'), 'library.db');
  const created = createApp(dbFilePath);
  database = created.db;

  return new Promise((resolve, reject) => {
    httpServer = created.app.listen(0, '127.0.0.1', () => {
      const addr = httpServer.address();
      resolve(addr.port);
    });
    httpServer.on('error', reject);
  });
}

async function createMainWindow(port) {
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    title: 'Lise Kütüphane Yönetim Sistemi',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    backgroundColor: '#f6f3ec',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Open target="_blank" external links (e.g. ISBNSearch.org, Kitapyurdu, GitHub) in default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !url.startsWith(`http://127.0.0.1:${port}`)) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(`http://127.0.0.1:${port}`);
}

app.whenReady().then(async () => {
  try {
    configureAutoUpdater();
    registerIpcHandlers();
    const port = await startEmbeddedServer();
    await createMainWindow(port);

    // Check for updates quietly 5 seconds after startup (packaged .exe only)
    if (app.isPackaged) {
      setTimeout(() => {
        autoUpdater.checkForUpdates().catch(() => {});
      }, 5000);
    }
  } catch (err) {
    dialog.showErrorBox(
      'Başlatma Hatası',
      `Lise Kütüphane Yönetim Sistemi başlatılamadı:\n\n${err?.message || err}`
    );
    app.quit();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  try {
    if (httpServer) httpServer.close();
    if (database) database.close();
  } catch {
    // ignore cleanup errors
  }
});
