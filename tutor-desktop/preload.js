'use strict';
/*
 * La página es la misma que la de la app de Android y habla con "AndroidBridge".
 * Aquí se ofrece ese mismo puente, pero hecho para la computadora.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('AndroidBridge', {
  escritorio: true,
  saveFile: (nombre, mime, base64) => ipcRenderer.send('guardar-archivo', { nombre, mime, base64 }),
  shareFile: (nombre, mime, base64, app) => ipcRenderer.send('compartir-archivo', { nombre, mime, base64, app }),
  setRecordatorio: json => ipcRenderer.send('recordatorio', json),
  pedirPermisoNotificaciones: () => ipcRenderer.send('probar-aviso'),
  abrirEnlace: url => ipcRenderer.send('abrir-enlace', url),
  // Copia automática diaria en una carpeta (ver main.js).
  respaldoInfo: () => ipcRenderer.sendSync('respaldo-info'),
  respaldoElegir: () => ipcRenderer.send('respaldo-elegir'),
  respaldoEscribir: json => ipcRenderer.send('respaldo-escribir', json),
  respaldoQuitar: () => ipcRenderer.send('respaldo-quitar')
});

// Avisa a la página cuando se eligió la carpeta (el mismo evento que usa la app de Android).
ipcRenderer.on('respaldo-elegido', () => window.dispatchEvent(new CustomEvent('respaldo-elegido')));
