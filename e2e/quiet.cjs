const { app, BrowserWindow } = require('electron');

if (process.platform === 'darwin') app.setActivationPolicy('accessory');
BrowserWindow.prototype.show = () => {};
BrowserWindow.prototype.focus = () => {};
app.focus = () => {};
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.on('browser-window-created', (_e, window) =>
  window.webContents.setBackgroundThrottling(false),
);
