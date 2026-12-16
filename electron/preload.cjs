const { ipcRenderer } = require('electron');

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
