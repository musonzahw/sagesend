const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sagesendDesktop', {
  saveToFolder: (request) => ipcRenderer.invoke('sagesend:save-to-folder', request),
  saveToDownloads: (request) => ipcRenderer.invoke('sagesend:save-to-downloads', request),
  openNetworkSettings: () => ipcRenderer.invoke('sagesend:open-network-settings'),
});

window.addEventListener('DOMContentLoaded', () => {
  const updateTheme = () => {
    const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    ipcRenderer.send('sagesend:theme-changed', theme);
  };

  updateTheme();
  new MutationObserver(updateTheme).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class'],
  });
});
