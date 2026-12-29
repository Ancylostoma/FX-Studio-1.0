/**
 * A campaign: one order, or one form, and the same thing goes to the Telegram channel, to a group of Facebook and to the
 * WhatsApp status, with a text for each place and one yes for all of them. First the bot is connected as the person
 * would do it, pasting the message of @BotFather.
 *
 * SIMULATED: Telegram is mock-telegram.cjs, Facebook and WhatsApp Web are their stand-ins, and the model is mock-llm.cjs.
 * The web, the extension, the server, the worker and Chromium are the real ones.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { copyExtension, launch, openPanel, run, signIn } = require('./browser.cjs');
const { file, myGroups, notifications, page, PLACES } = require('./facebook-page.cjs');
const { KEY } = require('./mock-telegram.cjs');
const { whatsapp } = require('./whatsapp-page.cjs');

const BASE = process.env.E2E_BASE_URL || 'http://localhost:8790';
const OUT = process.env.E2E_OUT || path.join(__dirname, 'output');
const TELEGRAM = `http://127.0.0.1:${process.env.MOCK_LLM_PORT || 8799}/telegram/posts`;
const FACEBOOK = 'https://www.facebook.com';
const WEB = 'https://web.whatsapp.com';
const GROUP = '/groups/ventas';
const started = Date.now();
const step = (name) => console.log(`  ${((Date.now() - started) / 1000).toFixed(0)}s ${name}`);

run('Campaign test', async (dir, after) => {
  fs.mkdirSync(OUT, { recursive: true });
  const ext = copyExtension(dir, { 'http://localhost:8787': BASE, 'const PATIENCE = 1;': 'const PATIENCE = 0.3;' }, [WEB], ['manifest.json', 'api.js', 'background.js', 'composer.js', 'facebook.js', 'whatsapp.js']);
  const ctx = await launch(dir, ext, { width: 1100, height: 860 });
  after(() => ctx.close());
  const published = [];
  const statuses = [];
  await ctx.route(`${FACEBOOK}/**`, (route) => {
    const at = new URL(route.request().url()).pathname.replace(/\/$/, '');
    if (at === '/published') published.push(route.request().postDataJSON());
    if (route.request().resourceType() !== 'document') return route.fulfill({ status: 204 });
    const body = at === '/groups/joins' ? myGroups([[GROUP, 'Ventas de prueba'], ['/groups/tienda', 'Grupo de tienda']], ['/groups/ajeno', 'Grupo ajeno']) : at === '/notifications' ? notifications([]) : page({ ...(PLACES[at] ?? PLACES['/']), tells: true });
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body });
  });
  await ctx.route(`${WEB}/**`, (route) => {
    const what = new URL(route.request().url()).pathname === '/did' && route.request().postData();
    if (what && what.startsWith('status ')) statuses.push(what);
    if (route.request().resourceType() !== 'document') return route.fulfill({ status: 204 });
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: whatsapp({ chats: [{ name: 'Marta Ruiz', unread: 0, messages: [[false, 'Hola', '10:30']] }], linked: true }) });
  });
  const channel = async () => (await fetch(TELEGRAM)).json();
  const until = async (ready, seconds, what) => {
    for (const end = Date.now() + seconds * 1000; !(await ready()); await new Promise((ok) => setTimeout(ok, 200))) assert.ok(Date.now() < end, `${what}: not in ${seconds} seconds`);
  };

  const app = await ctx.newPage();
  await signIn(app, BASE);
  await app.goto(`${BASE}/#/control`);
  await app.getByRole('button', { name: 'Conectar la extensión' }).click();
  await app.getByText(/^Conectada\./).first().waitFor();
  const api = (method, url, body) => app.evaluate(async ([m, u, b]) => (await fetch(`/api${u}`, { method: m, headers: { 'x-marla-csrf': decodeURIComponent(/marla_csrf=([^;]+)/.exec(document.cookie)[1]), ...(b ? { 'content-type': 'application/json' } : {}) }, body: b && JSON.stringify(b) })).json(), [method, url, body]);
  // The suites before this one work for the same person.
  for (const { id } of await api('GET', '/facebook/groups')) await api('DELETE', `/facebook/groups/${id}`);
  await api('PUT', '/control/whatsapp', { write: true, statuses: true, perDay: 30, days: 30 });
  await api('PUT', '/control/facebook-auto', { perDay: 20, days: 30, places: ['groups', 'profile', 'pages'] });
  await api('POST', '/control/facebook-auto/groups', {});
  const panel = await openPanel(ctx, BASE);
  await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'work' }));
  await until(async () => (await api('GET', '/facebook/groups')).length === 2, 45, 'the list of groups');

  step('The bot is connected with the message of @BotFather, and its channel is found');
  await app.bringToFront();
  await app.goto(`${BASE}/#/connectors`);
  const entry = app.locator('section').filter({ has: app.getByRole('heading', { name: 'Telegram', exact: true }) }).last();
  await entry.getByRole('button', { name: 'Conectar' }).click();
  const dialog = app.getByRole('dialog');
  await dialog.getByText(/busca @BotFather/).waitFor();
  await app.screenshot({ path: path.join(OUT, '70-telegram-connect.png') });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  await app.evaluate((text) => navigator.clipboard.writeText(text), `Done! Congratulations on your new bot.\nUse this token to access the HTTP API:\n${KEY}\nKeep your token secure`);
  await dialog.getByLabel('Mensaje o clave de @BotFather').focus();
  await app.keyboard.press('Control+V');
  await dialog.getByRole('button', { name: 'Conectar' }).click();
  await app.getByRole('button', { name: 'Buscar mis canales' }).click();
  await app.getByText('Dulces de prueba').waitFor();
  await app.getByText('Publicar sin preguntarme').waitFor();
  await app.screenshot({ path: path.join(OUT, '71-telegram-found.png'), fullPage: true });
  assert.ok(!(await app.content()).includes(KEY), 'the key is not on the page');
  assert.ok(!JSON.stringify(await api('GET', '/connectors')).includes(KEY), 'nor in what the server says');

  step('From the form: what it is, a photo and three places. The texts are shown before anything goes out');
  await app.goto(`${BASE}/#/publications`);
  await app.getByRole('button', { name: 'Nueva campaña' }).click();
  await app.getByLabel('Qué quieres anunciar').fill('Galletas de chocolate a 50 pesos la bolsa. Entrega en el centro.');
  await app.locator('input[type=file]').first().setInputFiles([file('galletas.png', 150, 90, 40)]);
  await app.getByText('En Juanita').or(app.getByText('Subida')).first().waitFor();
  for (const name of ['Dulces de prueba', 'Mi estado de WhatsApp', 'Ventas de prueba']) await app.getByRole('checkbox', { name }).check();
  await app.screenshot({ path: path.join(OUT, '72-campaign-form.png'), fullPage: true });
  await app.getByRole('button', { name: 'Escribir los textos' }).click();
  const publish = app.getByRole('button', { name: 'Publicar en 3 sitios' });
  await publish.waitFor({ timeout: 30_000 });
  await app.getByAltText('galletas.png').first().waitFor();
  assert.deepEqual([await channel(), published, statuses], [[], [], []], 'nothing went out yet');
  await app.screenshot({ path: path.join(OUT, '73-campaign-texts.png'), fullPage: true });
  await app.setViewportSize({ width: 390, height: 800 });
  await app.screenshot({ path: path.join(OUT, '74-campaign-phone.png'), fullPage: true });
  assert.equal(await app.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'it fits in a phone');
  await app.setViewportSize({ width: 1100, height: 860 });
  await app.getByLabel('Texto para Telegram: Dulces de prueba').fill('Galletas de chocolate a 50 pesos 🍪');
  await publish.click();
  await app.getByText('Terminado', { exact: true }).waitFor({ timeout: 90_000 });
  assert.deepEqual(await channel(), [{ text: 'Galletas de chocolate a 50 pesos 🍪', photos: 1 }], 'the corrected text');
  assert.equal(published.length, 1);
  assert.equal(published[0].at, GROUP);
  assert.match(published[0].text, /Para el grupo/);
  assert.equal(published[0].photos.length, 1);
  assert.equal(statuses.length, 1);
  assert.match(statuses[0], /^status Para el estado.* \[image/);
  await app.getByRole('link', { name: 'Ver la publicación en Dulces de prueba' }).waitFor();
  await app.screenshot({ path: path.join(OUT, '75-campaign-done.png'), fullPage: true });
  assert.equal((await api('GET', '/control')).approvals.length, 0, 'nobody is asked again');

  step('With words, from the panel: one card with all the texts, and a place is left out');
  await panel.bringToFront();
  await panel.getByLabel('Qué necesitas').fill('Haz una campaña de mis flanes a 60 pesos en mi canal y en el grupo ventas de prueba');
  await panel.keyboard.press('Enter');
  const card = panel.getByRole('region', { name: /^Aprobar: Publicar la campaña en 2 sitios/ });
  await card.waitFor({ timeout: 45_000 });
  await panel.screenshot({ path: path.join(OUT, '76-campaign-panel.png'), fullPage: true });
  await card.getByLabel('Grupo Ventas de prueba').fill('');
  await card.getByRole('button', { name: 'Publicar donde haya texto' }).click();
  await until(async () => (await channel()).length === 2, 30, 'the second one in the channel');
  await panel.locator('#log').getByText('Terminado', { exact: true }).last().waitFor({ timeout: 30_000 });
  assert.match((await channel())[1].text, /Para el canal.*flanes/);
  assert.equal(published.length, 1, 'the group was left out');

  step('With the permission and an order to launch it, nobody is asked');
  await app.bringToFront();
  await app.goto(`${BASE}/#/connectors`);
  await app.getByRole('button', { name: 'Activar (30 días)' }).click();
  await app.getByText('Activado', { exact: true }).waitFor();
  const { id } = await api('POST', '/control/missions', { goal: 'Lanza una campaña de mis tartas a 90 pesos en mi canal y en el grupo ventas de prueba', key: `e2e-${Date.now()}` });
  await until(async () => (await api('GET', `/control/missions/${id}`)).status === 'completed', 60, 'the one that goes out by itself');
  assert.equal((await channel()).length, 3);
  assert.equal(published.length, 2);
  assert.equal((await api('GET', `/control/missions/${id}`)).approvals.filter((a) => a.status === 'pending').length, 0);

  // The suite that comes after works for the same person: this browser must not look available.
  await panel.bringToFront();
  await panel.getByRole('tab', { name: 'Permisos' }).click();
  await panel.getByRole('button', { name: 'Desconectar' }).click();
  await panel.getByRole('button', { name: 'Abrir Juanita' }).waitFor();
});
