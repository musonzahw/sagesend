const { app, BrowserWindow, dialog, ipcMain, Menu, shell } = require('electron');
const net = require('node:net');
const path = require('node:path');

const STARTUP_TIMEOUT_MS = 30000;
const TITLE_BAR_HEIGHT = 36;
let mainWindow;

Menu.setApplicationMenu(null);

function findAvailablePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(port);
      });
    });
  });
}

async function waitForBackend(url) {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  let lastError;

  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${url}/api/network-info`, {
        signal: AbortSignal.timeout(1000),
      });
      if (response.ok) return;
      lastError = new Error(`Backend returned HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(
    `SageSend's local transfer service did not start: ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`,
  );
}

function createWindow(url) {
  const isWindows = process.platform === 'win32';
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    title: 'SageSend',
    ...(isWindows
      ? {
          titleBarStyle: 'hidden',
          titleBarOverlay: {
            color: '#F7F4ED',
            symbolColor: '#111110',
            height: TITLE_BAR_HEIGHT,
          },
        }
      : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(app.getAppPath(), 'preload.cjs'),
      sandbox: true,
    },
  });

  const appOrigin = new URL(url).origin;
  ipcMain.on('sagesend:theme-changed', (event, theme) => {
    if (!isWindows || event.sender !== mainWindow.webContents) return;
    if (theme !== 'light' && theme !== 'dark') return;

    const dark = theme === 'dark';
    mainWindow.setTitleBarOverlay({
      color: dark ? '#000000' : '#F7F4ED',
      symbolColor: dark ? '#F5F1E8' : '#111110',
      height: TITLE_BAR_HEIGHT,
    });
  });
  mainWindow.webContents.on('did-finish-load', () => {
    if (!isWindows) return;
    void mainWindow.webContents.insertCSS(`
      body {
        padding-top: ${TITLE_BAR_HEIGHT}px !important;
      }

      body::before {
        content: "SageSend";
        position: fixed;
        z-index: 9999;
        top: 0;
        left: 0;
        right: 138px;
        height: ${TITLE_BAR_HEIGHT}px;
        box-sizing: border-box;
        padding-left: 14px;
        background: #F7F4ED;
        color: #111110;
        font: 500 13px/${TITLE_BAR_HEIGHT}px "Manrope", system-ui, sans-serif;
        -webkit-app-region: drag;
      }

      html.dark body::before {
        background: #000000;
        color: #F5F1E8;
      }
    `);
  });
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (new URL(targetUrl).origin !== appOrigin) event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    const target = new URL(targetUrl);
    if (target.protocol === 'https:' || target.protocol === 'http:') {
      void shell.openExternal(targetUrl);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = undefined;
  });
  void mainWindow.loadURL(url);
}

async function startDesktopApp() {
  process.env.NODE_ENV = 'production';
  process.chdir(app.getAppPath());

  const port = await findAvailablePort();
  process.env.PORT = String(port);
  require(path.join(app.getAppPath(), 'backend.cjs'));

  const appUrl = `http://127.0.0.1:${port}`;
  await waitForBackend(appUrl);
  createWindow(appUrl);
}

app.whenReady().then(startDesktopApp).catch((error) => {
  const message = error instanceof Error ? error.stack || error.message : String(error);
  dialog.showErrorBox('SageSend could not start', message);
  app.quit();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (mainWindow === undefined) app.quit();
});
