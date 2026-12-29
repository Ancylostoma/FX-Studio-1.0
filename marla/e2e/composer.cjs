/**
 * New posts on Facebook, from the words to seeing them published: the panel, the real Juanita, the real
 * extension and a model that is a test double.
 *
 * SIMULATED: Facebook is the stand-in of facebook-page.cjs.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, devices } = require('playwright');
const { copyExtension, html, launch, openPanel, run, serve, sameSession, signIn, workerOf } = require('./browser.cjs');
const { file, page, PLACES } = require('./facebook-page.cjs');

const BASE = process.env.E2E_BASE_URL || 'http://localhost:8790';
const OUT = process.env.E2E_OUT || path.join(__dirname, 'output');
const TEXT = 'Vendo mi bicicleta por 120 USD. 🚲\n\n- Rueda 26\n- Con casco\n\n¿Te interesa?';
const flat = (s) => s.replace(/\s+/g, ' ').trim();

const started = Date.now();
/** Where the test is, with its time: a failure in CI is easier to place. */
const step = (name) => console.log(`  ${((Date.now() - started) / 1000).toFixed(0)}s ${name}`);

run('Facebook composer test', async (dir, after) => {
  fs.mkdirSync(OUT, { recursive: true });
  let locked = false;
  const { origin, close } = await serve((req, res) => {
    const p = PLACES[req.url.split('?')[0]];
    if (locked) return html(res, '<!doctype html><title>Facebook</title><form><input name="email"><input name="pass" type="password"></form>');
    html(res, p ? page(p) : '<!doctype html><title>Facebook</title><div role="main">No encontrado</div>', p ? 200 : 404);
  });
  after(close);
  const shop = await serve((_req, res) => html(res, '<!doctype html><title>Tienda</title>'));
  after(shop.close);
  const ext = copyExtension(dir, { 'http://localhost:8787': BASE, 'https://www.facebook.com': origin, 'const PATIENCE = 1;': 'const PATIENCE = 0.1;' });
  const ctx = await launch(dir, ext, { width: 760, height: 720 });
  after(() => ctx.close());

  // Facebook was already open before the extension was there, as when it is updated: it has no helper yet.
  const facebook = await ctx.newPage();
  await facebook.goto(`${origin}/groups/ventas`);
  const worker = await workerOf(ctx);

  const app = await ctx.newPage();
  await signIn(app, BASE);
  await app.goto(`${BASE}/#/control`);
  await app.getByRole('button', { name: 'Conectar la extensión' }).click();
  await app.getByText(/^Conectada\./).first().waitFor();

  const panel = await openPanel(ctx, origin);
  await panel.getByText('Facebook: grupo «Ventas de prueba».', { exact: false }).waitFor();

  /* From the words to Facebook, without touching its box: photos in order, one removed, and not published. */
  step('From the words to Facebook');
  const chooser = panel.waitForEvent('filechooser');
  await panel.getByRole('button', { name: 'Adjuntar fotografías' }).click();
  await (await chooser).setFiles([file('roja.png', 200, 30, 30), file('verde.png', 30, 160, 60), file('azul.png', 30, 60, 200)]);
  const tray = panel.locator('#attached');
  await tray.getByText('3 fotos listas').waitFor();
  await tray.getByRole('button', { name: 'Mover azul.png antes' }).click();
  await tray.getByRole('button', { name: 'Mover azul.png antes' }).click();
  await tray.getByRole('button', { name: 'Quitar verde.png' }).click();
  await panel.getByRole('button', { name: 'Preparar publicación' }).click();
  await panel.keyboard.type('vendo mi bicicleta');
  await panel.keyboard.press('Enter');
  await panel.getByText(/Veo 2 fotos\./).waitFor();
  const cards = panel.locator('.post');
  const first = cards.nth(0);
  /** Waits for what the card has to say. If it ends up saying something else, the test says what. */
  const says = async (card, words, seconds = 12) => {
    await card.getByText(words, typeof words === 'string' ? { exact: true } : undefined).first().waitFor({ timeout: seconds * 1000 }).catch(async () => {
      throw new Error(`Expected ${words}, and the card says: ${flat(await card.innerText())}`);
    });
  };
  await says(first, 'Te toca a ti');
  await first.getByText(/Está escrita en Facebook, con sus fotos/).waitFor();
  const dialog = facebook.getByRole('dialog', { name: 'Crear publicación' });
  assert.equal(flat(await dialog.getByRole('textbox').innerText()), flat(TEXT));
  assert.equal((await dialog.getByRole('textbox').innerText()).includes('🚲'), true);
  assert.deepEqual(await dialog.locator('img').evaluateAll((all) => all.map((i) => i.dataset.name)), ['azul.png', 'roja.png']);
  assert.deepEqual(await facebook.evaluate(() => [log.opened, log.published.length, log.faked.length]), [1, 0, 2], 'the box and the photo button, once each');
  await panel.screenshot({ path: path.join(OUT, '17-publication-panel.png') });
  await facebook.screenshot({ path: path.join(OUT, '18-publication-ready.png') });

  /* The person presses Facebook's own button: Juanita sees it come out. */
  step("The person presses Facebook's own button");
  await dialog.getByRole('button', { name: 'Publicar', exact: true }).click();
  await says(first, 'Publicada');

  /* "Publish now": the same button does it all, once, and only says "published" when it is seen. */
  step('"Publish now"');
  // A side panel is always in view. Here it is a tab, and Chrome slows down the ones behind.
  const make = async (text, where) => {
    await panel.bringToFront();
    const n = await cards.count();
    await panel.getByLabel('Qué necesitas').fill(`Escríbeme una publicación: ${text}`);
    await panel.keyboard.press('Enter');
    const card = cards.nth(n);
    await card.getByLabel('Texto de la publicación').fill(text);
    await card.getByLabel('Texto de la publicación').blur();
    if (where) await card.getByLabel('Dónde se publica').selectOption({ label: where });
    return card;
  };
  const publish = (card) => card.getByRole('button', { name: 'Publicar ahora' }).click();
  const at = async (p) => {
    await facebook.goto(`${origin}${p}`);
    await panel.reload();
    await panel.getByText(`Facebook: ${p === '/' ? 'tu perfil' : `grupo «${PLACES[p].name}»`}.`, { exact: false }).waitFor();
  };
  const done = () => facebook.evaluate(() => log.published);

  const second = await make('Vendo cuna de madera 🪵\n\n40 USD');
  assert.equal(await facebook.evaluate(() => log.published.length), 1, 'a draft goes nowhere');
  const more = panel.waitForEvent('filechooser');
  await second.getByRole('button', { name: 'Adjuntar fotografías' }).click();
  await (await more).setFiles([file('cuna.png', 120, 80, 40)]);
  await second.getByText('1 foto lista').waitFor();
  await publish(second);
  await says(second, 'Publicada');
  assert.deepEqual((await done()).slice(1).map((x) => [flat(x.text), x.photos]), [['Vendo cuna de madera 🪵 40 USD', ['cuna.png']]]);
  await panel.screenshot({ path: path.join(OUT, '19-publication-done.png') });

  /* The same again: it asks first. */
  step('The same again');
  const twin = await make('Vendo cuna de madera 🪵\n\n40 USD');
  await publish(twin);
  await twin.getByText(/Esto mismo ya se publicó/).waitFor();
  assert.equal((await done()).length, 2);
  await twin.getByRole('button', { name: 'Publicarla otra vez' }).waitFor();

  /* A post half written by the person is never written over. */
  step('A post half written by the person is never written over');
  await facebook.locator('#opener').click();
  await dialog.getByRole('textbox').click();
  await facebook.keyboard.type('esto lo escribo yo');
  const half = await make('Otra cosa distinta');
  await publish(half);
  await says(half, /Ya tienes una publicación a medias/);
  assert.equal(flat(await dialog.getByRole('textbox').innerText()), 'esto lo escribo yo');

  /* The profile, chosen in the card while another page is in front. */
  step('The profile');
  await at('/groups/ventas');
  const profile = await make('Hola a todos desde mi perfil', 'Perfil: Mi perfil');
  const one = panel.waitForEvent('filechooser');
  await profile.getByRole('button', { name: 'Adjuntar fotografías' }).click();
  await (await one).setFiles([file('playa.png', 40, 160, 200)]);
  await says(profile, '1 foto lista');
  await profile.getByRole('button', { name: 'Preparar en Facebook' }).click();
  await says(profile, 'Te toca a ti');
  // Left ready and then published from here: the text and the photo that are there are not put twice.
  await panel.bringToFront();
  await publish(profile);
  await says(profile, 'Publicada');
  const home = ctx.pages().find((x) => x.url() === `${origin}/`);
  assert.deepEqual((await home.evaluate(() => log.published)).map((x) => [flat(x.text), x.photos.length]), [['Hola a todos desde mi perfil', 1]]);
  await home.close();

  /* The group reviews: sent is not published. */
  step('The group reviews');
  await at('/groups/revisa');
  const review = await make('Para el grupo que revisa');
  await publish(review);
  await says(review, 'Enviada al administrador');

  /* It closed and nothing is seen: it says so, does not repeat it, and the person tells. */
  step('It closed and nothing is seen');
  await at('/groups/mudo');
  const silent = await make('Para el grupo mudo');
  await publish(silent);
  await says(silent, /No sé si llegó a salir/, 70);
  assert.equal(await silent.getByRole('button', { name: 'Publicar ahora' }).count(), 0);
  assert.equal((await done()).length, 1);
  await silent.getByRole('button', { name: 'No salió' }).click();
  await silent.getByRole('button', { name: 'Publicar ahora' }).waitFor();

  /* Facebook puts a limit: it stops there. */
  step('Facebook puts a limit');
  await at('/groups/limite');
  const limit = await make('Para el grupo con límite');
  await publish(limit);
  await says(limit, /Facebook ha puesto un límite: «No puedes usar esta función/);

  /* Places where Facebook does not let this person write: the exact reason, and nothing pressed. */
  step('Places where Facebook does not let this person write');
  for (const [where, why] of [['/groups/tienda', /solo deja publicar con su formulario de venta/], ['/groups/ajeno', /Todavía no eres miembro/]]) {
    await at(where);
    const card = await make(`Para ${where}`);
    await publish(card);
    await says(card, why, 30);
    assert.deepEqual(await facebook.evaluate(() => [log.opened, log.faked.length]), [0, 0]);
  }

  /* Signed out: it says that, and does not touch the form. */
  step('Signed out');
  await at('/groups/ventas');
  const out = await make('Con la sesión cerrada');
  locked = true;
  await facebook.reload();
  await panel.getByText(/Facebook pide iniciar sesión/).first().waitFor();
  await publish(out);
  await says(out, 'No salió');
  assert.equal(await facebook.locator('input[name=pass]').inputValue(), '');
  locked = false;

  /* STOP while it is under way: nothing comes out. */
  step('STOP while it is under way');
  await at('/groups/lento');
  const stop = await make('Esta no debe salir');
  await publish(stop);
  await facebook.waitForFunction(() => log.opened === 1); // it already opened the box
  // The order to stop takes its time, and "go on" is pressed meanwhile: it must not arrive before it.
  await panel.route('**/control/stop', async (r) => {
    await new Promise((ok) => setTimeout(ok, 1500));
    await r.continue().catch(() => undefined);
  });
  await panel.getByRole('button', { name: 'Parar todo' }).click();
  await panel.getByText('Todo está parado.', { exact: false }).waitFor();
  await says(stop, /Lo paraste antes de publicar/);
  assert.deepEqual(await done(), [], `nothing comes out after STOP; the card says: ${flat(await stop.innerText())}`);
  await panel.getByRole('button', { name: 'Reanudar' }).click();
  await panel.getByText('Todo está parado.', { exact: false }).waitFor({ state: 'hidden' });

  /* From the phone: the photos in the chat, the approval there, and the computer publishes it. */
  step('From the phone');
  await at('/groups/ventas');
  await app.goto(`${BASE}/#/facebook`);
  await app.locator('details').filter({ hasText: 'Añadir un grupo' }).evaluate((d) => (d.open = true));
  await app.getByLabel('Nombre').fill('Ventas de prueba');
  await app.getByLabel(/Enlace del grupo|URL del grupo/).fill('https://www.facebook.com/groups/ventas');
  await app.getByRole('button', { name: 'Añadir', exact: true }).click();
  await app.getByRole('link', { name: 'Preparar publicación' }).waitFor();
  const mobile = await chromium.launch();
  after(() => mobile.close());
  const phone = await (await mobile.newContext({ ...devices['Pixel 7'], locale: 'es-ES' })).newPage();
  phone.setDefaultTimeout(15_000);
  await sameSession(phone, ctx, BASE);
  await phone.goto(`${BASE}/#/assistant`);
  await phone.getByRole('button', { name: 'Nueva conversación' }).first().click();
  const gallery = phone.waitForEvent('filechooser');
  await phone.getByRole('button', { name: 'Adjuntar', exact: true }).click();
  await phone.getByRole('button', { name: 'Adjuntar fotografías' }).click();
  await (await gallery).setFiles([file('silla.png', 180, 120, 60), file('mesa.png', 90, 60, 40), file('sobra.png', 0, 0, 0)]);
  await phone.getByText('Subida').nth(2).waitFor();
  await phone.getByRole('button', { name: 'Quitar sobra.png' }).click();
  await phone.getByRole('button', { name: 'Mover mesa.png antes' }).click();
  await phone.screenshot({ path: path.join(OUT, '20-phone-attached.png') });
  await phone.getByRole('textbox').fill('Publica en el grupo Ventas de prueba: Vendo mesa y silla');
  await phone.getByRole('button', { name: 'Enviar' }).click();
  const asking = phone.getByRole('region', { name: 'Publicación' });
  await asking.getByText('Espera tu visto bueno').waitFor().catch(async () => {
    await phone.screenshot({ path: path.join(OUT, 'failed-phone.png') });
    throw new Error(`The phone shows: ${flat(await phone.locator('main').innerText())}`);
  });
  await asking.getByText(/Se publica en tu navegador/).waitFor();
  assert.equal(await asking.getByLabel('Editar publicación').inputValue(), 'Vendo mesa y silla (veo 2 fotos)');
  assert.deepEqual(await done(), [], 'nothing goes out before the approval');
  await phone.screenshot({ path: path.join(OUT, '21-phone-approval.png') });
  await asking.getByRole('button', { name: 'Publicar ahora' }).click();
  await facebook.bringToFront();
  await phone.getByText('Juanita la vio publicada en Facebook.').waitFor({ timeout: 45_000 });
  assert.deepEqual((await done()).map((x) => [flat(x.text), x.photos]), [['Vendo mesa y silla (veo 2 fotos)', ['mesa.png', 'silla.png']]]);
  await phone.screenshot({ path: path.join(OUT, '22-phone-published.png') });
  await phone.goto(`${BASE}/#/publications`);
  await phone.getByRole('tab', { name: 'Publicadas' }).click();
  await phone.getByRole('button', { name: /Vendo mesa y silla/ }).waitFor();
  await mobile.close();

  /* A page without permission, and no permission at all. */
  step('A page without permission');
  const other = await ctx.newPage();
  await other.goto(shop.origin);
  const blind = await openPanel(ctx, shop.origin);
  await blind.getByText(/No tengo permiso para esta web/).waitFor();
  await blind.getByRole('button', { name: 'Dar permiso' }).first().click();
  assert.equal(await blind.getByRole('tab', { name: 'Permisos' }).getAttribute('aria-selected'), 'true');

  assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get('publishing')).publishing ?? null), null, 'nothing is left under way');
  await panel.getByRole('tab', { name: 'Permisos' }).click();
  await panel.getByRole('button', { name: 'Desconectar' }).click();
  await panel.getByRole('button', { name: 'Abrir Juanita' }).waitFor();
});
