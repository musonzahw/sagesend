const { app, BrowserWindow, dialog, ipcMain, Menu, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const STARTUP_TIMEOUT_MS = 30000;
const BACKEND_PORT = 3000;
const TITLE_BAR_HEIGHT = 36;
let mainWindow;

Menu.setApplicationMenu(null);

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
  const saveDownload = async (request, destination) => {
    if (
      !request ||
      typeof request.url !== 'string' ||
      typeof request.fileName !== 'string'
    ) {
      throw new Error('A download URL and filename are required.');
    }

    const downloadUrl = new URL(request.url);
    if (
      downloadUrl.origin !== appOrigin ||
      !downloadUrl.pathname.startsWith('/d/')
    ) {
      throw new Error('Only SageSend share links can be saved here.');
    }

    const safeName = path
      .basename(request.fileName)
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .trim();
    if (!safeName || safeName === '.' || safeName === '..') {
      throw new Error('The download filename is invalid.');
    }

    const response = await fetch(downloadUrl, { redirect: 'error' });
    if (!response.ok) {
      throw new Error(
        response.status === 401
          ? 'The transfer PIN was not accepted.'
          : `The download server returned HTTP ${response.status}.`,
      );
    }
    if ((response.headers.get('content-type') || '').includes('text/html')) {
      throw new Error('The server returned a web page instead of the requested file.');
    }
    if (!response.body) {
      throw new Error('The download server returned an empty response.');
    }

    const parsedName = path.parse(safeName);
    for (let attempt = 0; attempt < 1000; attempt += 1) {
      const fileName =
        attempt === 0
          ? safeName
          : `${parsedName.name} (${attempt})${parsedName.ext}`;
      const outputPath = path.join(destination, fileName);
      let outputFile;
      try {
        outputFile = await fs.open(outputPath, 'wx');
      } catch (error) {
        if (error && error.code === 'EEXIST') continue;
        throw error;
      }

      try {
        await pipeline(
          Readable.fromWeb(response.body),
          outputFile.createWriteStream(),
        );
        return { canceled: false, fileName };
      } catch (error) {
        try {
          await fs.unlink(outputPath);
        } catch (cleanupError) {
          if (cleanupError.code !== 'ENOENT') {
            throw new Error(
              'The download failed and its incomplete file could not be removed.',
              { cause: cleanupError },
            );
          }
        }
        throw error;
      }
    }

    throw new Error('Could not find an unused filename in the destination folder.');
  };

  const validateSender = (event) => {
    if (event.sender !== mainWindow?.webContents) {
      throw new Error('Untrusted request to save a file.');
    }
  };

  ipcMain.handle('sagesend:save-to-folder', async (event, request) => {
    validateSender(event);

    const folderChoice = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory'],
      title: 'Choose a folder for this file',
    });
    if (folderChoice.canceled || folderChoice.filePaths.length === 0) {
      return { canceled: true };
    }

    return saveDownload(request, folderChoice.filePaths[0]);
  });

  ipcMain.handle('sagesend:save-to-downloads', async (event, request) => {
    validateSender(event);
    return saveDownload(request, app.getPath('downloads'));
  });

  ipcMain.handle('sagesend:open-network-settings', async (event) => {
    if (event.sender !== mainWindow?.webContents) {
      throw new Error('Untrusted request to open network settings.');
    }
    if (process.platform === 'win32') {
      await shell.openExternal('ms-settings:network-wifi');
      return true;
    }
    if (process.platform === 'darwin') {
      await shell.openExternal('x-apple.systempreferences:com.apple.wifi');
      return true;
    }
    return false;
  });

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
        font: 500 13px/${TITLE_BAR_HEIGHT}px "Inter", system-ui, sans-serif;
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

  process.env.PORT = String(BACKEND_PORT);
  require(path.join(app.getAppPath(), 'backend.cjs'));

  const appUrl = `http://127.0.0.1:${BACKEND_PORT}`;
  try {
    await waitForBackend(appUrl);
  } catch (error) {
    if (error instanceof Error && error.message.includes('fetch failed')) {
      throw new Error(
        `Could not connect to SageSend's local service on port ${BACKEND_PORT}. ` +
          'Close any other SageSend instance using that port and restart the app.',
        { cause: error },
      );
    }
    throw error;
  }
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
