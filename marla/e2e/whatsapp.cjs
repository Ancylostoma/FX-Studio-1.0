/**
 * The person's WhatsApp Web, with a permission of its own. Nothing is opened until they give it. Then one order is
 * enough: she looks at the list without opening the chats, reads the one that they named, writes to who they named,
 * with photos too, posts a status, and archives or mutes. She asks when the name fits two, writes in no other chat, never presses
 * «Enviar» twice, and stops when they say so or when WhatsApp puts a limit. The QR is for the person.
 *
 * SIMULATED: WhatsApp Web is the stand-in of whatsapp-page.cjs, answered here at its real address, and the model is
 * mock-llm.cjs. The extension, the server, the worker and Chromium are the real ones. It does not show that the page
 * of the real WhatsApp is built like this today.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { copyExtension, launch, openPanel, run, signIn, signOf, workerOf } = require('./browser.cjs');
const { whatsapp } = require('./whatsapp-page.cjs');

const BASE = process.env.E2E_BASE_URL || 'http://localhost:8790';
const OUT = process.env.E2E_OUT || path.join(__dirname, 'output');
const WEB = 'https://web.whatsapp.com';
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const started = Date.now();
const step = (name) => console.log(`  ${((Date.now() - started) / 1000).toFixed(0)}s ${name}`);

const chat = (name, says, over = {}) => ({ name, unread: 0, messages: [[false, says, '10:30']], ...over });
const CHATS = [
  chat('Marta Ruiz', '¿Sigue disponible la lavadora? 🧺', { unread: 2, messages: [[false, 'Hola 👋', '10:28'], [true, 'Buenas, dime', '10:29'], [false, '¿Sigue disponible la lavadora? 🧺', '10:30', { quote: 'LO CITADO' }]] }),
  chat('Luis Gómez', 'Te mando la factura mañana'),
  chat('Familia 🏠', 'Nos vemos el domingo', { group: 'Tía Ana' }),
  chat('Ana Trabajo', 'La reunión es a las 9'),
  chat('Ana Vecina', 'Se fue la luz'),
  chat('Ana Gemela', 'Soy la primera'),
  chat('Ana Gemela', 'Soy la segunda'),
  chat('Avisos del barrio', 'Solo avisos', { locked: true }),
  chat('Rosa Borrador', 'Dime cuándo', { draft: 'Lo que yo estaba escribiendo' }),
  chat('Pepe Roto', 'Hola', { broken: true }),
  ...Array.from({ length: 24 }, (_, i) => chat(`Vecino ${i}`, `Hablamos otro día ${i}`)),
  chat('Abuela Carmen', 'Llámame cuando puedas', { unread: 1 }),
];

run('WhatsApp test', async (dir, after) => {
  fs.mkdirSync(OUT, { recursive: true });
  const did = [];
  const visits = [];
  let how = {};
  const ext = copyExtension(dir, { 'http://localhost:8787': BASE, 'const PATIENCE = 1;': 'const PATIENCE = 0.4;' }, [WEB], ['manifest.json', 'api.js', 'whatsapp.js']);
  const ctx = await launch(dir, ext, { width: 1000, height: 720 });
  after(() => ctx.close());
  await ctx.route(`${WEB}/**`, (route) => {
    const at = new URL(route.request().url());
    if (at.pathname === '/did') {
      did.push(route.request().postData());
      return route.fulfill({ status: 204 });
    }
    if (route.request().resourceType() !== 'document') return route.fulfill({ status: 204 });
    visits.push(at.pathname + at.search);
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: whatsapp({ chats: CHATS, linked: true, ...how }) });
  });
  const tabs = () => ctx.pages().filter((p) => p.url().startsWith(`${WEB}/`));
  const until = async (ready, seconds, what = 'it') => {
    for (const end = Date.now() + seconds * 1000; !(await ready()); await new Promise((ok) => setTimeout(ok, 200))) assert.ok(Date.now() < end, `${what}: not in ${seconds} seconds`);
  };
  const sent = () => did.filter((d) => d.startsWith('sent '));

  const app = await ctx.newPage();
  await signIn(app, BASE);
  await app.goto(`${BASE}/#/control`);
  await app.getByRole('button', { name: 'Conectar la extensión' }).click();
  await app.getByText(/^Conectada\./).first().waitFor();
  const panel = await openPanel(ctx, BASE);
  const errands = panel.locator('#log').getByRole('region', { name: 'Tu WhatsApp' });
  const last = () => errands.last();
  const tell = async (text) => {
    const before = await errands.count();
    await panel.getByLabel('Qué necesitas').fill(`[wa] ${text}`);
    await panel.keyboard.press('Enter');
    await until(async () => (await errands.count()) > before, 30, text);
  };
  const result = async (state = 'Terminado') => {
    await last().getByText(state, { exact: true }).waitFor({ timeout: 45_000 });
    // However it ended, the person finds the whole list, and not what was being looked for.
    if (tabs()[0]) await tabs()[0].waitForFunction(() => !document.querySelector('#pane-side .section') && !document.querySelector('#side .box')?.textContent, null, { timeout: 3000 });
    return flat(await last().innerText());
  };
  const signs = [];
  const watching = setInterval(async () => {
    for (const p of tabs()) {
      const s = await signOf(ctx, p);
      if (s && !signs.includes(s.text)) signs.push(s.text);
    }
  }, 150);
  after(() => clearInterval(watching));
  const reload = async (more) => {
    how = more;
    await (tabs()[0] ?? (await ctx.newPage())).goto(`${WEB}/`);
  };

  // E2E_PART runs only one of the five, which do not depend on each other.
  const part = (n) => !process.env.E2E_PART || process.env.E2E_PART === String(n);
  const allowed = () => app.evaluate(() => fetch('/api/control/whatsapp', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-marla-csrf': decodeURIComponent(/marla_csrf=([^;]+)/.exec(document.cookie)[1]) }, body: JSON.stringify({ write: true, statuses: true, days: 30, perDay: 20 }) }).then((r) => { if (!r.ok) throw new Error(`whatsapp: ${r.status}`); }));

  if (part(1)) {
  step('Without the permission she opens nothing, and says first what it can cost');
  await tell('¿Quién me ha escrito por WhatsApp?');
  await last().getByText(/puede bloquear tu número/).waitFor({ timeout: 30_000 });
  await last().getByText(/se envía a la IA que tienes elegida/).waitFor();
  await panel.screenshot({ path: path.join(OUT, '50-whatsapp-ask.png') });
  assert.deepEqual(visits, []);

  step('Only to read: the whole list, in its order, and no chat is opened');
  await last().getByRole('button', { name: 'Solo leer' }).click();
  const all = await result();
  assert.match(all, /\[1\] Marta Ruiz · SIN LEER · 10:30 · ¿Sigue disponible la lavadora\? 🧺 \/ \[2\] Luis Gómez · 10:30/);
  assert.match(all, /\[35\] Abuela Carmen · SIN LEER/);
  assert.equal(all.match(/Ana Gemela/g).length, 2, 'two people with the same name are two');
  assert.deepEqual([visits, did], [['/'], []]);
  assert.ok(signs.some((s) => /^Juanita está trabajando · Mirando tu WhatsApp/.test(s)), signs.join(' | '));
  assert.equal(tabs().length, 1);
  await tabs()[0].screenshot({ path: path.join(OUT, '51-whatsapp-list.png') });
  await panel.screenshot({ path: path.join(OUT, '52-whatsapp-result.png') });

  step('The chat that they named, told apart who said what; the rest of the list does not go to the AI');
  await tell('Dime qué me escribió Marta en el WhatsApp');
  const read = await result();
  assert.match(read, /Conversación con Marta Ruiz.*Marta Ruiz: Hola 👋 \/ \[10:29, 27\/12\/2026\] Tú: Buenas, dime \/ \[10:30, 27\/12\/2026\] Marta Ruiz: ¿Sigue disponible la lavadora\? 🧺/);
  assert.doesNotMatch(read, /Luis|Abuela|LO CITADO/);
  assert.deepEqual(did.splice(0), ['opened Marta Ruiz']);

  step('Words in all the chats');
  await tell('Busca «factura» en mi WhatsApp');
  assert.match(await result(), /Lo que sale al buscar «factura».*Luis Gómez.*Te mando la factura mañana/);
  assert.deepEqual(did.splice(0), []);

  step('Allowed only to read, a message waits for the person, and nothing is written');
  await tell('Dile a Luis Gómez que llego tarde');
  await last().getByRole('button', { name: 'Aprobar esta vez' }).waitFor({ timeout: 30_000 });
  await panel.screenshot({ path: path.join(OUT, '53-whatsapp-approve.png') });
  assert.deepEqual(did, []);
  await last().getByLabel('Texto', { exact: true }).fill('Llego tarde, a las 8 😅\n\n¿Vale?');
  await last().getByRole('button', { name: 'Aprobar esta vez' }).click();
  assert.match(await result(), /Enviado a Luis Gómez/);
  assert.deepEqual(did.splice(0), ['opened Luis Gómez', 'sent Luis Gómez: Llego tarde, a las 8 😅\n\n¿Vale?']);

  step('With the permission to write, one order is enough: it is asked for in Permisos');
  await panel.getByRole('tab', { name: 'Permisos' }).click();
  const card = panel.getByRole('region', { name: 'WhatsApp', exact: true });
  await card.getByRole('button', { name: 'Leer y escribir lo que yo ordene (30 días)' }).click();
  await card.getByText(/escribir lo que me ordenes\. Hoy 0 de 10/).waitFor();
  await panel.getByRole('tab', { name: 'Hablar' }).click();
  await tell('Dile a familia que el domingo llevo el postre'); // a group, and its emoji is not said
  assert.match(await result(), /Enviado a Familia 🏠: «El domingo llevo el postre»/);
  assert.deepEqual(did.splice(0), ['opened Familia 🏠', 'sent Familia 🏠: El domingo llevo el postre']);
  assert.ok(signs.some((s) => /Escribiendo a familia/.test(s)), signs.join(' | '));
  await tabs()[0].screenshot({ path: path.join(OUT, '54-whatsapp-sent.png') });

  }
  if (part(1)) {
  step('What stays written down of all that has nobody’s messages in it');
  const kept = await app.evaluate(async () => {
    const { missions } = await (await fetch('/api/control')).json();
    return JSON.stringify(await Promise.all(missions.map(async (m) => (await (await fetch(`/api/control/missions/${m.id}`)).json()).activity)));
  });
  assert.match(kept, /Mandar un WhatsApp a Luis Gómez/);
  assert.doesNotMatch(kept, /Buenas, dime|Te mando la factura|Se fue la luz|Abuela/);
  }
  if (part(2)) {
  await allowed();
  step('Far down in the list, and to two people with one order');
  await tell('Dile a Abuela Carmen y a Marta Ruiz que voy el sábado');
  assert.match(await result(), /Enviado a Abuela Carmen: «Voy el sábado».*Enviado a Marta Ruiz: «Voy el sábado»/);
  assert.deepEqual(did.splice(0).filter((d) => d.startsWith('sent')), ['sent Abuela Carmen: Voy el sábado', 'sent Marta Ruiz: Voy el sábado']);

  step('«Ana» are several: she asks, and one click is enough');
  await tell('Dile a Ana que ya voy');
  await last().getByRole('button', { name: 'Ana Vecina' }).waitFor({ timeout: 30_000 });
  assert.equal(await last().getByRole('button', { name: 'En todos' }).count(), 0);
  await panel.screenshot({ path: path.join(OUT, '55-whatsapp-which.png') });
  assert.deepEqual(did.splice(0), []);
  await last().getByRole('button', { name: 'Ana Vecina' }).click();
  await result();
  assert.deepEqual(did.splice(0), ['opened Ana Vecina', 'sent Ana Vecina: Ya voy']);

  step('Two with the same name: nobody can tell them apart, so she writes to neither');
  await tell('Dile a Ana Gemela que ya voy');
  assert.match(await result('No salió'), /más de un chat que se llama «Ana Gemela»/);
  assert.deepEqual(did.splice(0), []);

  step('A number that is not in the list, and one that has no WhatsApp');
  await tell('Dile a +53 5 123 4567 que me interesa');
  await result();
  assert.deepEqual([did.splice(0), visits.at(-1)], [['opened +53 5 123 4567 5351234567', 'sent 5351234567: Me interesa'], '/send?phone=5351234567']);
  await tell('Dile a +53 5 123 0000 que me interesa');
  assert.match(await result('No salió'), /no tiene WhatsApp, o no es válido/);
  assert.deepEqual(did.splice(0), []);

  step('What she must not touch: something half written, and a group where only admins write');
  await tell('Dile a Rosa Borrador que mañana');
  assert.match(await result('No salió'), /a medio escribir. No lo toqué/);
  assert.equal(flat(await tabs()[0].locator('footer .box').innerText()), 'Lo que yo estaba escribiendo');
  await tell('Dile a Avisos del barrio que hola a todos');
  assert.match(await result('No salió'), /no deja escribir en este chat. Solo los admins/);
  assert.deepEqual(did.splice(0).filter((d) => d.startsWith('sent')), []);

  step('WhatsApp marks it in red: it is not told as sent');
  await tell('Dile a Pepe Roto que hola');
  assert.match(await result('No salió'), /no pudo enviarlo/);
  assert.deepEqual(did.splice(0), ['opened Pepe Roto', 'sent Pepe Roto: Hola']);

  step('With no connection it stays in the chat with a clock, and that is what is told');
  await reload({ offline: true });
  await tell('Dile a Luis Gómez que estoy sin red');
  assert.match(await result(), /todavía no lo ha enviado: saldrá cuando/);
  assert.deepEqual(did.splice(0).filter((d) => d.startsWith('sent')), ['sent Luis Gómez: Estoy sin red']);

  step('Archiving and muting, from the menu of the chat, without opening it');
  await reload({ cancel: true, filter: 'No leídos' });
  await tell('Archiva el chat de Vecino 3');
  assert.match(await result(), /Archivé el chat de Vecino 3/);
  await tell('Silencia a Vecino 4');
  assert.match(await result(), /Silencié el chat de Vecino 4/);
  assert.deepEqual(did.splice(0), ['Archivar chat: Vecino 3', 'Silenciar notificaciones: Vecino 4', 'for Siempre']);

  }
  const attach = async () => {
  const chooser = panel.waitForEvent('filechooser');
  await panel.getByRole('button', { name: 'Adjuntar fotografías' }).first().click();
  const png = await app.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 300, height: 200 });
    c.getContext('2d').fillRect(20, 20, 200, 100);
    return c.toDataURL('image/png').split(',')[1];
  });
  await (await chooser).setFiles([{ name: 'lavadora.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }]);
  await panel.locator('#attached img').first().waitFor();
  };
  if (part(3)) {
  await allowed();
  step('With photos: they go with their text, once');
  await attach();
  await tell('Dile a Luis Gómez que esta es la lavadora');
  await result();
  const [opened, withPhoto, ...rest] = did.splice(0);
  assert.deepEqual([opened, rest], ['opened Luis Gómez', []]);
  assert.match(withPhoto, /^sent Luis Gómez: Esta es la lavadora \[image\/\w+ \d{3,}\]$/);

  step('«Parar» in the sign, while it was at it: nothing goes out');
  await tabs()[0].bringToFront();
  await reload({ slow: 6000 });
  const signsNow = () => signOf(ctx, tabs()[0]);
  await tell('Dile a Marta Ruiz que no salga');
  await until(async () => (await signsNow())?.button, 20, 'the button of the sign');
  const { button } = await signsNow();
  await tabs()[0].mouse.click(button.x, button.y);
  await last().getByText('Cancelado', { exact: true }).waitFor({ timeout: 30_000 });
  await new Promise((ok) => setTimeout(ok, 5000));
  assert.deepEqual(did.splice(0).filter((d) => d.startsWith('sent')), []);

  step('Not linked with the phone: the person scans it, says so, and she goes on');
  await reload({ linked: false });
  await tell('Dile a Marta Ruiz que ya está');
  await last().getByText(/no está vinculado con tu teléfono.*Dispositivos vinculados/).waitFor({ timeout: 45_000 });
  await panel.screenshot({ path: path.join(OUT, '56-whatsapp-qr.png') });
  await tabs()[0].evaluate(() => window.scanned());
  await last().getByRole('button', { name: 'Ya está' }).click();
  assert.match(await result(), /Enviado a Marta Ruiz: «Ya está»/);
  assert.deepEqual(did.splice(0).filter((d) => d.startsWith('sent')), ['sent Marta Ruiz: Ya está']);

  step('A limit that WhatsApp puts: she stops there and does not try the next one');
  await reload({ limit: 'Tu cuenta está restringida por ahora. No puedes iniciar chats nuevos.' });
  await tell('Dile a Luis Gómez y a Marta Ruiz que feliz año');
  assert.match(await result('No salió'), /ha puesto un límite a tu cuenta.*No lo intenté/);
  assert.deepEqual(did.splice(0).filter((d) => d.startsWith('opened')), ['opened Luis Gómez']);

  step('The worker of the extension dies with «Enviar» pressed: it is not sent again');
  await reload({ limit: undefined, offline: true });
  await tell('Dile a Vecino 7 que una sola vez');
  await until(() => sent().length === 1, 30, 'the message');
  const cdp = await ctx.browser()?.newBrowserCDPSession().catch(() => null);
  const worker = await workerOf(ctx);
  if (cdp) {
    const { targetInfos } = await cdp.send('Target.getTargets');
    await cdp.send('Target.closeTarget', { targetId: targetInfos.find((t) => t.type === 'service_worker' && t.url === worker.url()).targetId });
  } else {
    // This Chromium gives no session of the whole browser: the closest is that the page goes away with the answer.
    await tabs()[0].reload();
  }
  const uncertain = await result('Terminado a medias');
  assert.match(uncertain, /^Tu WhatsApp Terminado a medias (?!.*está hecho).*No pude ver si el mensaje para Vecino 7 llegó a salir/);
  assert.deepEqual(did.splice(0).filter((d) => d.startsWith('sent')), ['sent Vecino 7: Una sola vez']);

  step('It is seen in Permisos, and taken away there: the next order asks again');
  await app.bringToFront();
  await app.goto(`${BASE}/#/control?tab=perms`);
  await app.reload();
  const perms = app.locator('details', { has: app.getByRole('heading', { name: 'WhatsApp', exact: true }) });
  await perms.locator('summary').first().click();
  await perms.getByText(/Hoy \d+ de 20 mensajes/).waitFor();
  await app.screenshot({ path: path.join(OUT, '57-whatsapp-on.png'), fullPage: true });
  await perms.getByRole('button', { name: 'Quitar permiso' }).click();
  await perms.getByRole('button', { name: 'Solo leer' }).waitFor();
  await app.screenshot({ path: path.join(OUT, '58-whatsapp-off.png'), fullPage: true });
  await tell('¿Quién me ha escrito ahora por WhatsApp?');
  await last().getByRole('button', { name: 'Solo leer' }).waitFor({ timeout: 30_000 });
  await last().getByRole('button', { name: 'Cancelar' }).click();
  }
  if (part(4)) {
  await allowed();
  const posted = () => did.splice(0).filter((d) => d !== 'statuses');
  await reload({});
  step('A status with text, with one order: no chat is opened, and she goes back to the chats');
  await tell('Sube a mi estado que hoy hay ofertas 🧺');
  assert.match(await result(), /Tu estado está subido. Se ve durante 24 horas: «Hoy hay ofertas 🧺»/);
  assert.deepEqual(did.splice(0), ['statuses', 'status Hoy hay ofertas 🧺']);
  assert.ok(signs.some((s) => /Subiendo tu estado/.test(s)), signs.join(' | '));
  await tabs()[0].locator('#side').waitFor();

  step('Only «?», written in a hurry: it goes up, and the chats are not looked at');
  await tell('Entra a whatsapp y sube un ? a estado');
  assert.match(await result(), /Tu estado está subido. Se ve durante 24 horas: «\?»/);
  assert.deepEqual(did.splice(0), ['statuses', 'status ?']);

  step('The same again is asked first, and nothing goes out without the yes');
  await tell('Sube a mi estado que hoy hay ofertas 🧺');
  await last().getByText(/Hoy ya subiste esto mismo/).waitFor({ timeout: 30_000 });
  await panel.screenshot({ path: path.join(OUT, '60-status-approve.png') });
  assert.deepEqual(did, []);
  await last().getByRole('button', { name: 'Rechazar' }).click();
  assert.match(await result('Terminado a medias'), /No subí tu estado porque lo rechazaste/);

  step('With a photo, in English, and with a chat of the person open: nothing touches that chat');
  await reload({ english: true, posted: 'Today at 9:40 am' });
  await tabs()[0].locator('.chat').first().click();
  await tabs()[0].locator('footer .box').waitFor();
  await attach();
  await tell('Sube a mi estado que vendo esta lavadora');
  await result();
  const [opened, withPhoto, ...rest] = posted();
  assert.deepEqual([opened, rest], ['opened Marta Ruiz', []]);
  assert.match(withPhoto, /^status Vendo esta lavadora \[image\/\w+ \d{3,}\]$/);
  await tabs()[0].screenshot({ path: path.join(OUT, '61-status-after.png') });

  step('Only the photo: she does not make up a text');
  await reload({});
  await attach();
  await tell('Sube esta foto a mi estado');
  await result();
  assert.match(posted()[0], /^status  \[image\/\w+ \d{3,}\]$/);
  }
  if (part(5)) {
  await allowed();
  const posted = () => did.splice(0).filter((d) => d !== 'statuses');
  const nothingLeft = () => tabs()[0].waitForFunction(() => !document.querySelector('.over') && !document.querySelector('.menu') && document.querySelector('#side'), null, { timeout: 5000 });
  step('What WhatsApp does not accept, or marks as not sent, is not told as posted; nothing stays half written');
  await reload({ status: 'stuck' });
  await tell('Sube a mi estado que uno');
  assert.match(await result('No salió'), /No subí tu estado. WhatsApp no lo aceptó/);
  await nothingLeft();
  await reload({ status: 'broken' });
  await tell('Sube a mi estado que dos');
  assert.match(await result('No salió'), /no pudo subirlo/);
  assert.deepEqual(posted(), ['status Uno', 'status Dos']);

  step('With no connection it stays going, and that is what is told');
  await reload({ offline: true });
  await tell('Sube a mi estado que tres');
  assert.match(await result(), /todavía lo está subiendo/);

  step('Nothing was seen to change: she says that she does not know, and does not press again');
  await reload({ status: 'silent', posted: 'hace 5 minutos' });
  await tell('Sube a mi estado que cuatro');
  assert.match(await result('Terminado a medias'), /No pude ver si tu estado llegó a salir. Míralo en «Mi estado»/);
  assert.deepEqual(posted(), ['status Tres', 'status Cuatro']);
  await nothingLeft();

  step('A limit that WhatsApp puts');
  await reload({ limit: 'Tu cuenta está restringida por ahora.' });
  await tell('Sube a mi estado que cinco');
  assert.match(await result('No salió'), /ha puesto un límite a tu cuenta/);
  assert.deepEqual(posted(), ['status Cinco']);
  }
  assert.ok(did.every((d) => !/^(blocked|deleted|looked|the )/.test(d)));

  // The suite that comes after works for the same person: this browser must not look available.
  await panel.getByRole('tab', { name: 'Permisos' }).click();
  await panel.screenshot({ path: path.join(OUT, '59-whatsapp-panel.png') });
  await panel.getByRole('button', { name: 'Desconectar' }).click();
  await panel.getByRole('button', { name: 'Abrir Juanita' }).waitFor();
});
