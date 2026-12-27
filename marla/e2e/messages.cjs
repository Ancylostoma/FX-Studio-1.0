/**
 * Reading Messenger, with a permission of its own. Nothing is opened until the person gives it. Then she reads the
 * list of chats and says who is waiting, without opening any: whoever is on the other side would see «Visto». She
 * opens only the chat of somebody who was named. She never writes, and the PIN of Messenger is for the person.
 *
 * SIMULATED: Messenger is the stand-in of facebook-page.cjs, answered here at Facebook's real address, and the model
 * is mock-llm.cjs. The extension, the server, the worker and Chromium are the real ones. It does not show that the
 * page of the real Messenger is built like this today.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { copyExtension, launch, openPanel, run, signIn, signOf } = require('./browser.cjs');
const { messenger } = require('./facebook-page.cjs');

const BASE = process.env.E2E_BASE_URL || 'http://localhost:8790';
const OUT = process.env.E2E_OUT || path.join(__dirname, 'output');
const FACEBOOK = 'https://www.facebook.com';
const LOOK = 'Mira si tengo mensajes nuevos en Messenger';
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const started = Date.now();
const step = (name) => console.log(`  ${((Date.now() - started) / 1000).toFixed(0)}s ${name}`);

const chat = (n, name, last, ago, unread, says = [last]) => [`/messages/t/${n}`, name, last, ago, unread, says];
const CHATS = [
  chat(1, 'Marta Prueba', '¿Sigue disponible la lavadora?', '2 h', true, ['Marta: Hola', 'Marta: Vi tu anuncio', 'Marta: ¿Sigue disponible la lavadora?', 'Marta: Puedo pasar el sábado']),
  chat(2, 'Luis Prueba', 'Tú: Gracias', '1 d', false),
  ...Array.from({ length: 17 }, (_, i) => chat(10 + i, `Vecino ${i}`, `Hablamos otro día ${i}`, '3 d', false)),
  // Encrypted, and so far down that it only shows by scrolling.
  ['/messages/e2ee/t/99', 'Abuela Prueba', 'Llámame cuando puedas', '6 d', true, ['Llámame cuando puedas']],
];

run('Messenger test', async (dir, after) => {
  fs.mkdirSync(OUT, { recursive: true });
  const visits = [];
  let how = {};
  const ctx = await launch(dir, copyExtension(dir, { 'http://localhost:8787': BASE, 'const PATIENCE = 1;': 'const PATIENCE = 0.4;' }, [], ['manifest.json', 'api.js', 'composer.js', 'facebook.js', 'messages.js']), { width: 900, height: 720 });
  after(() => ctx.close());
  await ctx.route(`${FACEBOOK}/**`, (route) => {
    const at = new URL(route.request().url()).pathname.replace(/\/$/, '');
    if (at === '/pin') how = {};
    if (route.request().resourceType() !== 'document') return route.fulfill({ status: 204 });
    visits.push(at);
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: messenger(CHATS, { at: CHATS.find(([p]) => p === at)?.[0], ...how }) });
  });
  const facebook = () => ctx.pages().filter((p) => p.url().startsWith(`${FACEBOOK}/`));
  const until = async (ready, seconds) => {
    for (const end = Date.now() + seconds * 1000; !(await ready()); await new Promise((ok) => setTimeout(ok, 300))) assert.ok(Date.now() < end, `not in ${seconds} seconds`);
  };

  const app = await ctx.newPage();
  await signIn(app, BASE);
  await app.goto(`${BASE}/#/control`);
  await app.getByRole('button', { name: 'Conectar la extensión' }).click();
  await app.getByText(/^Conectada\./).first().waitFor();
  // Reading Facebook is allowed. That does not include the messages.
  await app.evaluate(() => fetch('/api/control/sites', { method: 'POST', headers: { 'content-type': 'application/json', 'x-marla-csrf': decodeURIComponent(/marla_csrf=([^;]+)/.exec(document.cookie)[1]) }, body: JSON.stringify({ site: 'facebook.com', level: 'read' }) }).then((r) => { if (!r.ok) throw new Error(`sites: ${r.status}`); }));
  const panel = await openPanel(ctx, BASE);
  const errands = panel.locator('#log').getByRole('region', { name: 'Mensajes de Messenger' });
  const last = () => errands.last();
  const tell = async (text) => {
    const before = await errands.count();
    await panel.getByLabel('Qué necesitas').fill(text);
    await panel.keyboard.press('Enter');
    await until(async () => (await errands.count()) > before, 30);
  };
  const result = async () => {
    await last().getByText('Terminado', { exact: true }).waitFor({ timeout: 45_000 });
    return flat(await last().locator('.result').innerText());
  };
  const signs = [];
  const watching = setInterval(async () => {
    for (const p of facebook()) {
      const s = await signOf(ctx, p);
      if (s && !signs.includes(s.text)) signs.push(s.text);
    }
  }, 150);
  after(() => clearInterval(watching));

  step('Without the permission she opens nothing, and says what it means before asking for it');
  await tell(LOOK);
  await last().getByText(/se envía a la IA que tienes elegida/).waitFor({ timeout: 30_000 });
  await last().getByText(/puede ver «Visto»/).waitFor();
  await panel.screenshot({ path: path.join(OUT, '40-messages-ask.png') });
  assert.deepEqual(visits, []);

  step('With it she reads the list to the end and opens no chat');
  await last().getByRole('button', { name: 'Dejar que los lea (30 días)' }).click();
  assert.equal(await result(), 'Chats: 20. [Chat 1] Marta Prueba · SIN LEER · ¿Sigue disponible la lavadora? · 2 h / [Chat 20] Abuela Prueba · SIN LEER · Llámame cuando puedas · 6 d');
  assert.deepEqual(visits, ['/messages/new'], 'the model wanted to open the first chat, and nobody had named her');
  assert.ok(signs.some((s) => /^Juanita está trabajando · Mirando tus mensajes/.test(s)), signs.join(' | '));
  const [tab] = facebook();
  assert.equal(facebook().length, 1);
  assert.deepEqual(await tab.evaluate(() => window.touched), [], 'she presses and writes nothing');
  await tab.screenshot({ path: path.join(OUT, '41-messages-list.png') });
  await panel.screenshot({ path: path.join(OUT, '42-messages-result.png') });

  step('The chat of somebody who was named');
  await tell('Dime qué me escribió marta en Messenger');
  assert.match(await result(), /Leído: .*Marta: Vi tu anuncio \/ Marta: ¿Sigue disponible la lavadora\? \/ Marta: Puedo pasar el sábado$/);
  assert.deepEqual(visits.slice(1), ['/messages/new', '/messages/t/1']);
  assert.deepEqual(await tab.evaluate(() => window.touched), []);

  step('Facebook opens the last chat by itself: she says so');
  how = { opens: '/messages/t/1' };
  await tell(`${LOOK} otra vez`);
  assert.match(await result(), /^Chats: 20\. Aviso: Facebook abrió sola la conversación con Marta Prueba, y puede salirle como vista\./);

  step('The PIN: she stops, the person types it, and she goes on');
  how = { pin: true };
  await tell(`${LOOK} ahora`);
  await last().getByText(/Messenger pide tu PIN para enseñar tus chats\. Ponlo tú/).waitFor({ timeout: 45_000 });
  assert.equal(await tab.locator('#pin').inputValue(), '');
  await panel.screenshot({ path: path.join(OUT, '43-messages-pin.png') });
  await tab.locator('#pin').fill('123456'); // the person
  await until(() => !how.pin, 5);
  await last().getByRole('button', { name: 'Ya está' }).click();
  assert.match(await result(), /^Chats: 20\. \[Chat 1\] Marta/);

  step('What stays written down has no names in it');
  const kept = await app.evaluate(async () => {
    const get = async (u) => (await fetch(u)).json();
    const { missions } = await get('/api/control');
    return JSON.stringify(await Promise.all(missions.map(async (m) => (await get(`/api/control/missions/${m.id}`)).activity)));
  });
  assert.match(kept, /Abrí facebook\.com: Messenger/);
  assert.doesNotMatch(kept, /Marta|Abuela|te envió un mensaje/);

  step('It is seen in Permisos, and taken away there: the next order asks again');
  await app.goto(`${BASE}/#/control?tab=perms`);
  const card = app.locator('details', { hasText: 'Leer mis mensajes de Messenger' });
  await card.locator('summary').first().click();
  await card.getByText('Activado', { exact: true }).waitFor();
  await app.screenshot({ path: path.join(OUT, '44-messages-on.png'), fullPage: true });
  await card.getByRole('button', { name: 'Quitar permiso' }).click();
  await card.getByRole('button', { name: 'Dejar que los lea (30 días)' }).waitFor();
  await app.screenshot({ path: path.join(OUT, '45-messages-off.png'), fullPage: true });
  const seen = visits.length;
  await tell(`${LOOK} de nuevo`);
  await last().getByRole('button', { name: 'Dejar que los lea (30 días)' }).waitFor({ timeout: 30_000 });
  assert.equal(visits.length, seen);
  await last().getByRole('button', { name: 'Cancelar' }).click();
  await panel.getByRole('tab', { name: 'Permisos' }).click();
  await panel.getByRole('region', { name: 'Leer mis mensajes de Messenger' }).getByRole('button', { name: 'Dejar que los lea (30 días)' }).waitFor();
  await panel.screenshot({ path: path.join(OUT, '46-messages-panel.png') });

  // The suite that comes after works for the same person: this browser must not look available.
  await panel.getByRole('button', { name: 'Desconectar' }).click();
  await panel.getByRole('button', { name: 'Abrir Juanita' }).waitFor();
});
