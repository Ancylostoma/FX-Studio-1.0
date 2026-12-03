'use strict';
/*
 * Mis Tutorías para la computadora (Windows).
 * Usa la misma página que la app de Android (tutor-android/app/src/main/assets/www),
 * vive en la bandeja del sistema y avisa de lo pendiente cada hora.
 */
const { app, BrowserWindow, Tray, Menu, Notification, dialog, shell, ipcMain, powerMonitor, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const { debeAvisar, resumen, resumenCobros, iso } = require('./recordatorio');

const ID_APP = 'com.ancylostoma.mistutorias';
const OCULTO = process.argv.includes('--oculto');   // así arranca al iniciar Windows: directo a la bandeja

let ventana = null;
let bandeja = null;
let saliendo = false;
let datosAviso = null;      // lo último que mandó la página (actividades, plan y ajustes)
let ultimoAviso = 0;
const avisos = [];          // se guardan para que Windows no los descarte antes de mostrarlos

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', mostrar);
  app.whenReady().then(iniciar);
}

function rutaPagina() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'www', 'index.html')
    : path.join(__dirname, '..', 'tutor-android', 'app', 'src', 'main', 'assets', 'www', 'index.html');
}

function rutaConfig() { return path.join(app.getPath('userData'), 'escritorio.json'); }
function leerConfig() {
  try { return JSON.parse(fs.readFileSync(rutaConfig(), 'utf8')); } catch (e) { return {}; }
}
function guardarConfig(c) {
  try { fs.writeFileSync(rutaConfig(), JSON.stringify(c)); } catch (e) { /* no es grave */ }
}

function iniciar() {
  app.setAppUserModelId(ID_APP);   // sin esto Windows no muestra las notificaciones

  // La primera vez se configura para abrirse sola al encender la computadora, en la bandeja.
  const config = leerConfig();
  if (!config.configurado) {
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true, args: ['--oculto'] });
    guardarConfig(Object.assign(config, { configurado: true }));
  }

  ventana = new BrowserWindow({
    width: 1100,
    height: 820,
    minWidth: 380,
    minHeight: 500,
    show: false,
    title: 'Mis Tutorías',
    backgroundColor: '#EEF2F7',
    icon: nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png')),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  ventana.loadFile(rutaPagina());
  ventana.once('ready-to-show', () => { if (!OCULTO) ventana.show(); });

  // Los enlaces externos se abren en el navegador o en su app, nunca dentro de la ventana.
  ventana.webContents.setWindowOpenHandler(({ url }) => { abrirEnlace(url); return { action: 'deny' }; });
  ventana.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:')) { e.preventDefault(); abrirEnlace(url); }
  });

  // Cerrar la ventana la manda a la bandeja: así los recordatorios siguen llegando.
  ventana.on('close', e => {
    if (saliendo) return;
    e.preventDefault();
    ventana.hide();
    const c = leerConfig();
    if (!c.avisoBandeja) {
      notificar('Mis Tutorías sigue abierta', 'Está junto al reloj de Windows y te seguirá recordando lo pendiente. Para cerrarla del todo: clic derecho en el icono → Salir.');
      guardarConfig(Object.assign(c, { avisoBandeja: true }));
    }
  });

  crearBandeja();

  // Cada minuto se mira si toca avisar; al volver de suspensión también.
  setInterval(revisar, 60 * 1000);
  powerMonitor.on('resume', () => setTimeout(revisar, 15000));
  setTimeout(revisar, 20 * 1000);   // primer aviso poco después de arrancar
}

function crearBandeja() {
  const icono = nativeImage.createFromPath(path.join(__dirname, 'build', 'bandeja.png'));
  bandeja = new Tray(icono);
  bandeja.setToolTip('Mis Tutorías');
  bandeja.on('click', mostrar);
  actualizarMenu();
}

function actualizarMenu() {
  const alIniciar = app.getLoginItemSettings({ args: ['--oculto'] }).openAtLogin;
  bandeja.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir Mis Tutorías', click: mostrar },
    { label: 'Ver lo pendiente ahora', click: () => revisar(true) },
    { label: 'Abrir el plan del día', click: () => mostrar('plan') },
    { type: 'separator' },
    {
      label: 'Abrir al iniciar Windows',
      type: 'checkbox',
      checked: alIniciar,
      enabled: app.isPackaged,
      click: item => { app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--oculto'] }); }
    },
    { type: 'separator' },
    { label: 'Salir', click: () => { saliendo = true; app.quit(); } }
  ]));
}

function mostrar(pestana) {
  if (!ventana) return;
  if (ventana.isMinimized()) ventana.restore();
  ventana.show();
  ventana.focus();
  if (pestana === 'plan' || pestana === 'cobros') {
    ventana.webContents.executeJavaScript('pestana = "' + pestana + '"; location.hash = "#/"; pintar();').catch(() => {});
  }
}

/* Pide a la página que recalcule el plan con la fecha de hoy y luego decide si avisar. */
async function revisar(forzar) {
  if (!ventana) return;
  try { await ventana.webContents.executeJavaScript('typeof syncNativo === "function" && syncNativo()'); } catch (e) { /* página cargando */ }
  const ahora = new Date();
  if (forzar !== true && !debeAvisar(datosAviso, ahora, ultimoAviso)) return;
  ultimoAviso = ahora.getTime();
  // Los cobros se recuerdan una vez al día (o cuando se pide ver lo pendiente).
  const config = leerConfig(), hoy = iso(ahora);
  const cobros = (forzar === true || config.cobrosAvisados !== hoy) ? resumenCobros(datosAviso) : null;
  if (cobros) {
    notificar(cobros.titulo, cobros.cuerpo, false, () => mostrar('cobros'));
    guardarConfig(Object.assign(leerConfig(), { cobrosAvisados: hoy }));
  }
  const r = resumen(datosAviso, ahora);
  if (!r) {
    if (forzar === true && !cobros) notificar('Nada pendiente para hoy', 'No hay actividades vencidas, que toquen hoy ni cobros pendientes.');
    return;
  }
  notificar(r.titulo, r.cuerpo, r.urgente, () => mostrar('plan'));
}

function notificar(titulo, cuerpo, urgente, alHacerClic) {
  if (!Notification.isSupported()) return;
  const n = new Notification({
    title: titulo,
    body: cuerpo,
    icon: nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png')),
    urgency: urgente ? 'critical' : 'normal'
  });
  n.on('click', alHacerClic || (() => mostrar()));
  n.on('close', () => { const i = avisos.indexOf(n); if (i >= 0) avisos.splice(i, 1); });
  avisos.push(n);
  n.show();
}

/* ---------- Puente con la página ---------- */

ipcMain.on('recordatorio', (e, json) => {
  try { datosAviso = JSON.parse(json); } catch (err) { /* se ignora un envío dañado */ }
});

ipcMain.on('probar-aviso', () => revisar(true));

ipcMain.on('abrir-enlace', (e, url) => abrirEnlace(url));

function tieneWhatsApp() {
  try { return !!app.getApplicationNameForProtocol('whatsapp://'); } catch (e) { return false; }
}

/* Los enlaces wa.me van directo a WhatsApp Desktop si está instalado; si no, al navegador. */
function abrirEnlace(url) {
  if (!/^(https?:|mailto:|tel:|whatsapp:)/i.test(url)) return;
  const wa = /^https:\/\/wa\.me\/(\d*)\?text=(.*)$/i.exec(url);
  if (wa && tieneWhatsApp()) {
    url = 'whatsapp://send?' + (wa[1] ? 'phone=' + wa[1] + '&' : '') + 'text=' + wa[2];
  }
  shell.openExternal(url).catch(() => {
    dialog.showMessageBox(ventana, { type: 'warning', message: 'No se pudo abrir el enlace.', detail: url });
  });
}

function carpetaReportes() {
  const dir = path.join(app.getPath('documents'), 'Mis Tutorías', 'Reportes');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function nombreLimpio(n) { return String(n || 'archivo').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'archivo'; }

/* "Guardar" (reporte Word o respaldo): pregunta dónde y, si es un Word, lo abre. */
ipcMain.on('guardar-archivo', async (e, { nombre, mime, base64 }) => {
  const esWord = /wordprocessingml/.test(mime);
  const r = await dialog.showSaveDialog(ventana, {
    defaultPath: path.join(esWord ? carpetaReportes() : app.getPath('documents'), nombreLimpio(nombre)),
    filters: esWord ? [{ name: 'Documento de Word', extensions: ['docx'] }] : [{ name: 'Respaldo', extensions: ['json'] }]
  });
  if (r.canceled || !r.filePath) return;
  try {
    fs.writeFileSync(r.filePath, Buffer.from(base64, 'base64'));
    if (esWord) shell.openPath(r.filePath);
  } catch (err) {
    dialog.showMessageBox(ventana, { type: 'error', message: 'No se pudo guardar el archivo.', detail: String(err.message || err) });
  }
});

/*
 * "Enviar por WhatsApp" en la computadora: WhatsApp no deja que otra app adjunte archivos,
 * así que se guarda el reporte, se abre su carpeta y se abre WhatsApp para arrastrarlo al chat.
 */
ipcMain.on('compartir-archivo', async (e, { nombre, mime, base64 }) => {
  try {
    const archivo = path.join(carpetaReportes(), nombreLimpio(nombre));
    fs.writeFileSync(archivo, Buffer.from(base64, 'base64'));
    shell.showItemInFolder(archivo);
    await shell.openExternal(tieneWhatsApp() ? 'whatsapp://' : 'https://web.whatsapp.com/');
    dialog.showMessageBox(ventana, {
      type: 'info',
      message: 'El reporte está listo para enviar',
      detail: 'Se guardó en ' + carpetaReportes() + ' y se abrió WhatsApp. Abre el chat de la persona y arrastra el archivo "' + path.basename(archivo) + '" a la conversación.'
    });
  } catch (err) {
    dialog.showMessageBox(ventana, { type: 'error', message: 'No se pudo preparar el reporte.', detail: String(err.message || err) });
  }
});

/* ---------- Copia automática ----------
 * Cada vez que cambian los datos se guarda "mis-tutorias-AAAA-MM-DD.json" en la carpeta elegida
 * (una por día, se conservan las últimas 30). Si la carpeta está dentro de OneDrive o Google Drive,
 * la copia queda también en la nube.
 */
const COPIAS_A_GUARDAR = 30;

function carpetaRespaldoPorDefecto() { return path.join(app.getPath('documents'), 'Mis Tutorías', 'Respaldos'); }
function estadoRespaldo() {
  const c = leerConfig();
  return {
    activo: c.respaldoActivo !== false,
    carpeta: c.respaldoCarpeta || carpetaRespaldoPorDefecto(),
    ultimo: c.respaldoUltimo || 0,
    error: c.respaldoError || ''
  };
}

ipcMain.on('respaldo-info', e => {
  const r = estadoRespaldo();
  e.returnValue = JSON.stringify({ activo: r.activo, lugar: r.carpeta, ultimo: r.ultimo, error: r.error, carpeta: true });
});

ipcMain.on('respaldo-elegir', async () => {
  const r = await dialog.showOpenDialog(ventana, {
    title: 'Carpeta para la copia automática',
    defaultPath: estadoRespaldo().carpeta,
    properties: ['openDirectory', 'createDirectory']
  });
  if (r.canceled || !r.filePaths[0]) return;
  guardarConfig(Object.assign(leerConfig(), { respaldoActivo: true, respaldoCarpeta: r.filePaths[0], respaldoError: '' }));
  ventana.webContents.send('respaldo-elegido');
});

ipcMain.on('respaldo-quitar', () => {
  guardarConfig(Object.assign(leerConfig(), { respaldoActivo: false }));
});

ipcMain.on('respaldo-escribir', (e, json) => {
  const r = estadoRespaldo();
  if (!r.activo || typeof json !== 'string' || json.indexOf('"alumnos"') < 0) return;
  try {
    fs.mkdirSync(r.carpeta, { recursive: true });
    const hoy = new Date();
    const nombre = 'mis-tutorias-' + hoy.getFullYear() + '-' + String(hoy.getMonth() + 1).padStart(2, '0') + '-' + String(hoy.getDate()).padStart(2, '0') + '.json';
    const destino = path.join(r.carpeta, nombre);
    // Primero a un archivo temporal y luego se renombra: así nunca queda una copia a medias.
    fs.writeFileSync(destino + '.tmp', json);
    fs.renameSync(destino + '.tmp', destino);
    const viejas = fs.readdirSync(r.carpeta).filter(f => /^mis-tutorias-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    viejas.slice(0, Math.max(0, viejas.length - COPIAS_A_GUARDAR)).forEach(f => {
      try { fs.unlinkSync(path.join(r.carpeta, f)); } catch (err) { /* se intenta la próxima vez */ }
    });
    guardarConfig(Object.assign(leerConfig(), { respaldoUltimo: Date.now(), respaldoError: '' }));
  } catch (err) {
    guardarConfig(Object.assign(leerConfig(), { respaldoError: String(err.message || err) }));
  }
});

app.on('before-quit', () => { saliendo = true; });
app.on('window-all-closed', e => e.preventDefault());   // sigue en la bandeja
