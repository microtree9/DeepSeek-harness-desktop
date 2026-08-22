'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deck', {
  /** Subscribe to status updates; returns an unsubscribe function. */
  onStatus(callback) {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('deck:status', listener);
    return () => ipcRenderer.removeListener('deck:status', listener);
  },
  /** Failure details for the error state, or null when none. */
  getFailure: () => ipcRenderer.invoke('deck:get-failure'),
  /** Restart the dsh server and reload the app. */
  retry: () => ipcRenderer.invoke('deck:retry'),
  /** Reveal the log file in the system file manager. */
  openLogs: () => ipcRenderer.invoke('deck:open-logs'),
  quit: () => ipcRenderer.invoke('deck:quit'),
});

// Workspace directory picker used by the Harness UI. See the matching
// `directory-picker:open` handler in the main process.
contextBridge.exposeInMainWorld('dshDesktopDirectoryPicker', {
  pick: () => ipcRenderer.invoke('directory-picker:open'),
});
