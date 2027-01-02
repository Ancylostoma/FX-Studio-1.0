/**
 * Several things at once, and the person going on with theirs. A message of WhatsApp goes out while the groups of
 * Facebook are being read; the person's tabs and their keyboard stay with them; closing her window in the middle does
 * not end the order; and if her window is covered she waits, says so, and at the end reads what there is.
 *
 * SIMULATED: Facebook and WhatsApp Web are the stand-ins of facebook-page.cjs and whatsapp-page.cjs, and the model is
 * mock-llm.cjs. A test cannot cover a window: the copy of the extension takes a page for covered when it has a cookie
 * that says so. When Windows really stops drawing a covered window is not seen here.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { copyExtension, launch, openPanel, run, signIn, signOf, workerOf } = require('./browser.cjs');
const { comment, myGroups, notifications, page } = require('./facebook-page.cjs');
const { whatsapp } = require('./whatsapp-page.cjs');

const BASE = process.env.E2E_BASE_URL || 'http://localhost:8790';
const OUT = process.env.E2E_OUT || path.join(__dirname, 'output');
const FACEBOOK = 'https://www.facebook.com';
const WEB = 'https://web.whatsapp.com';
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const started = Date.now();
const step = (name) => console.log(`  ${((Date.now() - started) / 1000).toFixed(0)}s ${name}`);
const REVIEW = 'haz una revision de los grupos de revolico por si hay comentarios nuevos';

run('Several things at once test', async (dir, after) => {
  fs.mkdirSync(OUT, { recursive: true });
  const groups = Object.fromEntries([1, 2, 3].map((n) => [`/groups/revolico${n}`, { name: `Revolico ${n}`, opener: 'Escribe algo...', posts: [`<b>Vecina</b> Busco cuna de bebé ${n}${comment('Rosa Prueba', '¿Sigue disponible?', '3 horas', '3 h')}`] }]));
  const swap = {
    'http://localhost:8787': BASE,
    'const PATIENCE = 1;': 'const PATIENCE = 0.3;',
    'const PATIENT_MS = 2 * 60_000;': 'const PATIENT_MS = 12_000;',
    'document.visibilityState': "(document.cookie.includes('covered') ? 'hidden' : 'visible')",
  };
  const ext = copyExtension(dir, swap, [WEB], ['manifest.json', 'api.js', 'background.js', 'tabs.js', 'sign.js', 'facebook.js', 'whatsapp.js']);
  const ctx = await launch(dir, ext, { width: 1000, height: 720 });
  after(() => ctx.close());
  const visits = [];
  const did = [];
  const note = (what) => did.push([what, Date.now()]);
  /** Facebook takes its time, so that there is something under way while the rest happens. */
  let slow = 500;
  await ctx.route(`${FACEBOOK}/**`, async (route) => {
    if (route.request().resourceType() !== 'document') return route.fulfill({ status: 204 });
    const at = new URL(route.request().url()).pathname.replace(/\/$/, '');
    visits.push([at, Date.now()]);
    await new Promise((ok) => setTimeout(ok, slow));
    const mine = Object.entries(groups).map(([k, g]) => [k, g.name]);
    const own = Object.keys(groups).find((k) => at === `${k}/my_posted_content`);
    const body = at === '/groups/joins' ? myGroups(mine, ['/groups/ajeno', 'Grupo ajeno']) : at === '/notifications' ? notifications([]) : page(own ? { ...groups[own], posts: [] } : (groups[at] ?? { name: 'Grupo ajeno', opener: 'Escribe algo...', posts: ['<b>Leo</b> Hola'] }));
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body }).catch(() => undefined);
  });
  const chat = (name, says) => ({ name, unread: 0, messages: [[false, says, '10:30']] });
  await ctx.route(`${WEB}/**`, (route) => {
    if (new URL(route.request().url()).pathname === '/did') {
      note(route.request().postData());
      return route.fulfill({ status: 204 });
    }
    if (route.request().resourceType() !== 'document') return route.fulfill({ status: 204 });
    note('load');
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: whatsapp({ chats: [chat('Marta Ruiz', 'Hola'), chat('Luis Gómez', 'Te mando la factura'), chat('Brother', 'Dime')], linked: true }) });
  });
  const sent = () => did.filter(([d]) => d.startsWith('sent '));
  const until = async (ready, seconds, what) => {
    for (const end = Date.now() + seconds * 1000; !(await ready()); await new Promise((ok) => setTimeout(ok, 200))) assert.ok(Date.now() < end, `${what}: not in ${seconds} seconds`);
  };

  const app = await ctx.newPage();
  await signIn(app, BASE);
  await app.goto(`${BASE}/#/control`);
  await app.getByRole('button', { name: 'Conectar la extensión' }).click();
  await app.getByText(/^Conectada\./).first().waitFor();
  const api = (method, url, body) => app.evaluate(async ([m, u, b]) => (await fetch(`/api${u}`, { method: m, headers: { 'x-marla-csrf': decodeURIComponent(/marla_csrf=([^;]+)/.exec(document.cookie)[1]), ...(b && { 'content-type': 'application/json' }) }, ...(b && { body: JSON.stringify(b) }) })).json(), [method, url, body]);
  // The suites before this one work for the same person, and left other groups with that name.
  for (const { id } of await api('GET', '/facebook/groups')) await api('DELETE', `/facebook/groups/${id}`);
  assert.equal((await api('PUT', '/control/whatsapp', { write: true, statuses: true, perDay: 30, days: 30 })).writes, true);
  await api('PUT', '/control/facebook-auto', { perDay: 5, days: 30, places: ['groups', 'profile', 'pages'] });
  await api('POST', '/control/facebook-auto/groups', {});
  const panel = await openPanel(ctx, BASE);
  await panel.evaluate(() => chrome.runtime.sendMessage({ type: 'work' }));
  await until(async () => (await api('GET', '/facebook/groups')).length === 3, 45, 'the list of groups');

  // What the person has open: a group with something half written, their WhatsApp behind it, and the page that they are using.
  const theirs = await ctx.newPage();
  await theirs.goto(`${FACEBOOK}/groups/ajeno/`);
  await theirs.locator('.box').first().fill('Esto lo estoy escribiendo yo');
  const chats = await ctx.newPage();
  await chats.goto(`${WEB}/`);
  await app.bringToFront();
  const worker = await workerOf(ctx);
  const front = await worker.evaluate(async (url) => {
    const [tab] = (await chrome.tabs.query({})).filter((t) => t.url?.startsWith(url));
    globalThis.moved = [];
    chrome.tabs.onActivated.addListener(({ tabId, windowId }) => windowId === tab.windowId && globalThis.moved.push(`tab ${tabId}`));
    chrome.windows.onFocusChanged.addListener((id) => id !== tab.windowId && globalThis.moved.push(`window ${id}`));
    return { windowId: tab.windowId, id: tab.id };
  }, `${BASE}/`);
  /** Where each tab is, as the person sees it. */
  const where = (url) => worker.evaluate(async (u) => (await chrome.tabs.query({})).filter((t) => t.url?.startsWith(u)).map(({ id, windowId, index, active }) => ({ id, windowId, index, active })), url);
  const [home] = await where(WEB);
  const mine = () => ctx.pages().filter((p) => p !== theirs && p.url().startsWith(`${FACEBOOK}/`));

  const send = async (text) => {
    await panel.getByLabel('Qué necesitas').fill(text);
    await panel.keyboard.press('Enter');
  };
  const errand = (name) => panel.locator('#log').getByRole('region', { name }).last();
  const ends = async (name, state = 'Terminado', timeout = 60_000) => {
    await errand(name).getByText(state, { exact: true }).waitFor({ timeout });
    return flat(await errand(name).innerText());
  };
  const REVIEWS = 'Comentarios nuevos en Revolico';
  const cover = (...sites) => ctx.addCookies(sites.map((url) => ({ name: 'covered', value: '1', url })));
  const uncover = () => ctx.clearCookies({ name: 'covered' });

  // E2E_PART runs only one of the four, which do not depend on each other.
  const part = (n) => !process.env.E2E_PART || process.env.E2E_PART === String(n);

  if (part(1)) {
  step('Two orders, one right after the other: the message goes out while the groups are being read');
  visits.length = did.length = 0;
  await send(REVIEW);
  await send('[wa] dile a Brother que estoy en camino');
  assert.equal(await panel.locator('#log .msg.person').count(), 2, 'the second one was taken without waiting for the answer to the first');
  await panel.screenshot({ path: path.join(OUT, '60-two-orders.png') });
  await ends('Tu WhatsApp');
  assert.deepEqual(sent().map(([d]) => d), ['sent Brother: Estoy en camino']);
  const review = await ends(REVIEWS);
  assert.match(review, /Miré 3 grupos/);
  assert.ok(visits.filter(([, at]) => at > sent()[0][1]).length >= 2, 'Facebook went on after the message');
  assert.ok(visits[0][1] < sent()[0][1], 'and had started before');
  await panel.screenshot({ path: path.join(OUT, '61-both-done.png') });

  step('Nothing of the person’s was taken: neither their page, nor their tab of Facebook, nor their WhatsApp');
  assert.deepEqual(await worker.evaluate(() => globalThis.moved), [], 'their window did not change of tab nor lose the keyboard');
  assert.equal(theirs.url(), `${FACEBOOK}/groups/ajeno/`);
  assert.equal(await theirs.locator('.box').first().innerText(), 'Esto lo estoy escribiendo yo');
  await until(async () => (await where(WEB))[0].windowId === front.windowId, 10, 'their WhatsApp back in its place');
  assert.deepEqual(await where(WEB), [home]);
  assert.equal(did.filter(([d]) => d === 'load').length, 0, 'and it was not loaded again');
  assert.equal(mine().length, 1);
  const [hers] = (await where(FACEBOOK)).filter((t) => t.windowId !== front.windowId);
  assert.ok(hers?.active, 'she works in a window of her own');

  step('Her window closes while she is reading: she opens it again and ends');
  visits.length = 0;
  slow = 300;
  await send(REVIEW);
  await until(() => visits.some(([at]) => at === '/groups/revolico2'), 45, 'the second group');
  await mine()[0].close();
  await ends(REVIEWS);
  assert.match(await errand(REVIEWS).innerText(), /Miré 3 grupos/);
  assert.equal(mine().length, 1);

  }
  if (part(2)) {
  slow = 200;
  step('Covered: she waits and says so, and the other order goes on meanwhile');
  const size = () => worker.evaluate(async (id) => (({ state, left, top, width, height }) => ({ state, left, top, width, height }))(await chrome.windows.get(id)), front.windowId);
  await worker.evaluate((id) => chrome.windows.update(id, { state: 'maximized' }), front.windowId);
  await panel.waitForTimeout(500);
  const was = await size();
  await cover(FACEBOOK);
  await send(REVIEW);
  await panel.locator('#covered').getByRole('button', { name: 'Hazte sitio' }).waitFor({ timeout: 30_000 });
  await panel.screenshot({ path: path.join(OUT, '62-covered.png') });
  assert.equal(was.state, 'maximized');
  const now = await size();
  assert.equal(now.state, 'normal');
  assert.ok(Math.abs(now.left - was.left) < 16 && Math.abs(was.width - 110 - now.width) < 16, `their window left her a strip, and no more: ${JSON.stringify([was, now])}`);
  await send('[wa] dile a Brother que ya voy');
  await ends('Tu WhatsApp');
  assert.equal(sent().length, 1);
  assert.equal(await panel.locator('#covered').isVisible(), true, 'and Facebook is still waiting');
  await uncover();
  await mine()[0].evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await panel.locator('#covered').waitFor({ state: 'hidden', timeout: 5000 });
  assert.match(await ends(REVIEWS), /Miré 3 grupos/);
  assert.doesNotMatch(await errand(REVIEWS).innerText(), /puede faltar algo/);
  await until(async () => (await size()).state === 'maximized', 10, 'their window as it was');

  }
  if (part(4)) {
  slow = 200;
  step('Covered all the time: in the end she reads what there is, and says that something may be missing');
  await cover(FACEBOOK, WEB);
  await send(REVIEW);
  // Half a minute of it is patience: what she waits for somebody to uncover her window, and until she asks again.
  assert.match(await ends(REVIEWS, 'Terminado a medias', 120_000), /Mi ventana estuvo tapada .* puede faltar algo/);
  await uncover();
  await panel.screenshot({ path: path.join(OUT, '63-may-be-missing.png') });
  await until(() => panel.locator('#covered').isHidden(), 10, 'the notice goes away');
  assert.deepEqual((await worker.evaluate(() => globalThis.moved)).filter((m) => m.startsWith('tab')), []);

  }
  if (part(3)) {
  step('Without WhatsApp open she opens it, and it goes away when the person opens theirs');
  await chats.close();
  await send('[wa] dile a Marta Ruiz que ya salí');
  await until(() => sent().some(([d]) => /Marta/.test(d)), 30, 'the message to Marta');
  await ends('Tu WhatsApp');
  await until(async () => !(await worker.evaluate(async () => Object.keys((await chrome.storage.session.get('tabs')).tabs ?? {}).length)), 20, 'the order is over');
  assert.equal((await where(WEB)).length, 1);
  const opened = await ctx.newPage();
  await opened.goto(`${WEB}/`);
  await until(async () => (await where(WEB)).length === 1, 5, 'only the one of the person');
  assert.equal(opened.isClosed(), false);

  step('«Parar» in her window ends that order, and the other one goes on');
  slow = 500;
  await send(REVIEW);
  await send('[wa] dile a Luis Gómez que llego tarde');
  let sign = null;
  await until(async () => {
    sign = mine()[0] && (await signOf(ctx, mine()[0]));
    return sign?.button && /Leyendo Revolico/.test(sign.text);
  }, 45, 'the sign');
  await mine()[0].mouse.click(sign.button.x, sign.button.y);
  await ends(REVIEWS, 'Cancelado');
  await ends('Tu WhatsApp');
  assert.deepEqual(sent().map(([d]) => d).at(-1), 'sent Luis Gómez: Llego tarde');

  step('«Adelante» with nothing under way says so, and nothing is opened');
  const before = visits.length;
  await send('adelante');
  await panel.getByText(/no tengo nada pendiente/).waitFor();
  assert.equal(await panel.getByText(/He leído 0|No he visto ningún texto/).count(), 0);
  assert.equal(visits.length, before);
  }
  await panel.getByRole('tab', { name: 'Permisos' }).click();
  await panel.screenshot({ path: path.join(OUT, '64-permissions.png'), fullPage: true });
  await panel.getByRole('button', { name: 'Desconectar' }).click();
  await panel.getByRole('button', { name: 'Abrir Juanita' }).waitFor();
});
