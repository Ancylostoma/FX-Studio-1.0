'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { debeAvisar, resumen } = require('../recordatorio');

const items = [
  { t: 'Assessment 1', a: 'Gina Fuentes', f: '2026-12-01', p: '2026-12-03' },  // vencida
  { t: 'Assessment 2', a: 'Gina Fuentes', f: '2026-12-03', p: '2026-12-03' },  // vence hoy
  { t: 'Assessment 3', a: 'Ana Ruiz', f: '', p: '2026-12-03' },                // toca hoy
  { t: 'Assessment 4', a: 'Ana Ruiz', f: '', p: '2026-12-02' },                // quedó de ayer
  { t: 'Assessment 5', a: 'Ana Ruiz', f: '', p: '2026-12-07' }                 // más adelante
];
const jueves = new Date(2026, 11, 3, 10, 0);
const sabado = new Date(2026, 11, 5, 10, 0);

test('resume lo vencido, lo que vence hoy y lo del plan', () => {
  const r = resumen({ items }, jueves);
  assert.strictEqual(r.total, 4);
  assert.strictEqual(r.titulo, 'Tienes 4 actividades pendientes');
  assert.match(r.cuerpo, /^1 vencida · 1 vence hoy · 2 del plan de hoy\n/);
  assert.match(r.cuerpo, /Vencida: Assessment 1 · Gina Fuentes/);
  assert.match(r.cuerpo, /y 1 más$/);
  assert.strictEqual(r.urgente, true);
});

test('en fin de semana solo avisa de fechas de entrega, salvo que se planifiquen', () => {
  assert.strictEqual(resumen({ items }, sabado).total, 2);   // vencida + la del jueves ya vencida
  assert.strictEqual(resumen({ items, finde: true }, sabado).total, 4);   // + las 2 del plan; la del lunes aún no
});

test('sin pendientes no hay aviso', () => {
  assert.strictEqual(resumen({ items: [items[4]] }, jueves), null);
  assert.strictEqual(resumen(null, jueves), null);
});

test('avisa cada hora dentro del horario', () => {
  const datos = { pc: { activo: true, cada: 60, desde: '08:00', hasta: '21:00' } };
  assert.strictEqual(debeAvisar(datos, jueves, 0), true);
  assert.strictEqual(debeAvisar(datos, jueves, jueves - 30 * 60000), false);
  assert.strictEqual(debeAvisar(datos, jueves, jueves - 60 * 60000), true);
  assert.strictEqual(debeAvisar(datos, new Date(2026, 11, 3, 7, 59), 0), false);
  assert.strictEqual(debeAvisar(datos, new Date(2026, 11, 3, 21, 0), 0), false);
  assert.strictEqual(debeAvisar({ pc: { activo: false } }, jueves, 0), false);
  assert.strictEqual(debeAvisar(null, jueves, 0), true);   // por defecto: activo, cada 60 min, 8 a 21
});

test('los cobros se resumen aparte', () => {
  const { resumenCobros } = require('../recordatorio');
  assert.strictEqual(resumenCobros({ cobros: [] }), null);
  const r = resumenCobros({ cobros: [{ a: 'Gina Fuentes', debe: '48 USD' }, { a: 'Luis Soto', debe: '28 USD' }] });
  assert.strictEqual(r.titulo, '2 cobros pendientes');
  assert.strictEqual(r.cuerpo, 'Gina Fuentes debe 48 USD\nLuis Soto debe 28 USD');
});
