'use strict';
/*
 * Lógica de los recordatorios de la computadora, sin Electron para poder probarla.
 * "datos" es lo que manda la página con syncNativo():
 *   { items: [{ t, a, f, p }], finde, pc: { activo, cada, desde, hasta } }
 * t = actividad, a = alumno, f = fecha de entrega (AAAA-MM-DD o ""), p = día que toca en el plan.
 */

function iso(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function minutos(hhmm, porDefecto) {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : porDefecto;
}
function ajustesPC(datos) {
  const pc = (datos && datos.pc) || {};
  return {
    activo: pc.activo !== false,
    cada: Math.max(15, Number(pc.cada) || 60),
    desde: minutos(pc.desde, 8 * 60),
    hasta: minutos(pc.hasta, 21 * 60)
  };
}

/* ¿Toca avisar ahora? Dentro del horario elegido y si pasó el intervalo desde el último aviso. */
function debeAvisar(datos, ahora, ultimo) {
  const pc = ajustesPC(datos);
  if (!pc.activo) return false;
  const m = ahora.getHours() * 60 + ahora.getMinutes();
  if (m < pc.desde || m >= pc.hasta) return false;
  return !ultimo || ahora - ultimo >= pc.cada * 60000 - 30000;
}

/* Texto del aviso, o null si no hay nada pendiente para hoy. */
function resumen(datos, ahora) {
  const items = (datos && datos.items) || [];
  const hoy = iso(ahora);
  const dia = ahora.getDay();
  const descanso = !(datos && datos.finde) && (dia === 0 || dia === 6);
  const vencidas = [], venceHoy = [], tocan = [];
  for (const it of items) {
    if (it.f && it.f < hoy) vencidas.push(it);
    else if (it.f === hoy) venceHoy.push(it);
    else if (!descanso && it.p && it.p <= hoy) tocan.push(it);
  }
  const total = vencidas.length + venceHoy.length + tocan.length;
  if (!total) return null;
  const partes = [];
  if (vencidas.length) partes.push(vencidas.length + (vencidas.length === 1 ? ' vencida' : ' vencidas'));
  if (venceHoy.length) partes.push(venceHoy.length + (venceHoy.length === 1 ? ' vence hoy' : ' vencen hoy'));
  if (tocan.length) partes.push(tocan.length + ' del plan de hoy');
  const lineas = vencidas.map(it => 'Vencida: ' + it.t + ' · ' + it.a)
    .concat(venceHoy.map(it => 'Vence hoy: ' + it.t + ' · ' + it.a))
    .concat(tocan.map(it => it.t + ' · ' + it.a));
  const muestra = lineas.slice(0, 3);
  if (lineas.length > 3) muestra.push('y ' + (lineas.length - 3) + ' más');
  return {
    total,
    titulo: total === 1 ? 'Tienes 1 actividad pendiente' : 'Tienes ' + total + ' actividades pendientes',
    cuerpo: partes.join(' · ') + '\n' + muestra.join('\n'),
    urgente: vencidas.length > 0
  };
}

/* Aviso de cobros (una vez al día): alumnos a los que toca recordarles el pago. */
function resumenCobros(datos) {
  const cobros = (datos && datos.cobros) || [];
  if (!cobros.length) return null;
  const lineas = cobros.slice(0, 3).map(c => c.a + ' debe ' + c.debe);
  if (cobros.length > 3) lineas.push('y ' + (cobros.length - 3) + ' más');
  return {
    total: cobros.length,
    titulo: cobros.length === 1 ? 'Cobro pendiente' : cobros.length + ' cobros pendientes',
    cuerpo: lineas.join('\n')
  };
}

module.exports = { debeAvisar, resumen, resumenCobros, ajustesPC, iso };
