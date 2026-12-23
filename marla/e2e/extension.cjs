/**
 * Loads the real Chrome extension and checks that it fills in an ad form and never submits it.
 * Both sites are stand-ins served by this script, and the browser cannot reach anything else. So it
 * never contacts Revolico, and cannot tell whether its real form uses the words the extension looks for.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { copyExtension, html, launch, run, serve } = require('./browser.cjs');

const OUT = process.env.E2E_OUT || path.join(__dirname, 'output');
const AD = { title: 'Bicicleta rueda 26', description: 'Frenos nuevos.\n- Casco <b>incluido</b>', category: 'Bicicletas', price: '12.000 CUP', contact: 'WhatsApp 5 555 1234' };
const FORM = `<!doctype html><meta charset="utf-8"><title>Insertar</title><header><input type="search" placeholder="Buscar por título"></header>
<form onsubmit="window.submitted=true;return false"><label for="t">Título del anuncio</label><input id="t">
<label>Precio <input type="number" name="price"></label><label>Moneda <select name="currency"><option value="">-</option><option value="USD">USD</option><option value="CUP">CUP</option></select></label>
<label>Descripción<textarea rows="4"></textarea></label><input type="tel" placeholder="Teléfono"><input type="password" name="title"><button>Publicar</button></form>
<script>window.typed=[];document.querySelectorAll('input,textarea,select').forEach(e=>e.addEventListener('input',()=>typed.push(e.tagName)))</script>`;

run('Extension test', async (dir, after) => {
  fs.mkdirSync(OUT, { recursive: true });
  const marlaSite = await serve((req, res) => html(res, '<!doctype html><title>Juanita</title>'));
  const adSite = await serve((req, res) => html(res, req.url === '/insertar' ? FORM : '<!doctype html><title>Portada</title><input type="search" placeholder="Buscar">'));
  after(marlaSite.close);
  after(adSite.close);
  const ext = copyExtension(dir, { 'http://localhost:8787': marlaSite.origin, 'https://www.revolico.com': adSite.origin });
  const ctx = await launch(dir, ext, { width: 900, height: 620 });
  after(() => ctx.close());

  const marla = await ctx.newPage();
  await marla.goto(marlaSite.origin);
  assert.equal(await marla.evaluate(() => document.documentElement.dataset.marlaExtension), JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8')).version);
  const [site] = await Promise.all([
    ctx.waitForEvent('page'),
    marla.evaluate((ad) => window.postMessage({ type: 'marla:ad', ad }, location.origin), AD),
  ]);
  const box = site.getByRole('region', { name: 'Juanita' });
  await box.getByText(AD.title).waitFor();
  await box.getByRole('button', { name: 'Rellenar el formulario' }).click();
  await box.getByText(/No veo ningún formulario/).waitFor();
  assert.equal(await site.locator('input').inputValue(), '', 'the search box must stay empty');

  await site.goto(`${adSite.origin}/insertar`);
  await box.getByRole('button', { name: 'Rellenar el formulario' }).click();
  await box.getByText('He rellenado: título, descripción, precio, moneda, teléfono.', { exact: false }).waitFor();
  assert.deepEqual(
    await site.evaluate(() => [...document.querySelectorAll('input,textarea,select')].map((e) => e.value)),
    ['', AD.title, '12000', 'CUP', AD.description, '5 555 1234', ''],
  );
  assert.equal(await site.evaluate(() => window.typed.length), 5, 'the page must notice every field');
  assert.equal(await site.evaluate(() => window.submitted), undefined, 'the extension must never submit');
  await site.screenshot({ path: path.join(OUT, '12-extension.png') });
  await box.getByRole('button', { name: 'Quitar' }).click();
  await box.waitFor({ state: 'detached' });
  await site.reload();
  await site.waitForTimeout(300);
  assert.equal(await box.count(), 0);
});
