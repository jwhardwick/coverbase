const { app } = require('electron');

if (app.dock) {
  app.dock.setIcon = (image) => {
    globalThis.dockIcon = image.getSize();
  };
}
