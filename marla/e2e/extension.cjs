/**
 * Loads the real Chrome extension and checks that it fills in an ad form and never submits it.
 * Both sites are stand-ins served by this script, and the browser cannot reach anything else. So it
 * never contacts Revolico, and cannot tell whether its real form uses the words the extension looks for.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const OUT = process.env.E2E_OUT || path.join(__dirname, 'output');
const AD = { title: 'Bicicleta rueda 26', description: 'Frenos nuevos.\n- Casco <b>incluido</b>', category: 'Bicicletas', price: '12.000 CUP', contact: 'WhatsApp 5 555 1234' };
const FORM = `<!doctype html><meta charset="utf-8"><title>Insertar</title><header><input type="search" placeholder="Buscar por título"></header>
<form onsubmit="window.submitted=true;return false"><label for="t">Título del anuncio</label><input id="t">
<label>Precio <input type="number" name="price"></label><label>Moneda <select name="currency"><option value="">-</option><option value="USD">USD</option><option value="CUP">CUP</option></select></label>
<label>Descripción<textarea rows="4"></textarea></label><input type="tel" placeholder="Teléfono"><input type="password" name="title"><button>Publicar</button></form>
<script>window.typed=[];document.querySelectorAll('input,textarea,select').forEach(e=>e.addEventListener('input',()=>typed.push(e.tagName)))</script>`;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marla-ext-'));
  const serve = async (page) => {
    const server = http.createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page(req.url)));
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    return { origin: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
  };
  const marlaSite = await serve(() => '<!doctype html><title>Juanita</title>');
  const adSite = await serve((url) => (url === '/insertar' ? FORM : '<!doctype html><title>Portada</title><input type="search" placeholder="Buscar">'));

  // The same files as the real extension, pointed at the stand-ins.
  const ext = path.join(dir, 'extension');
  fs.cpSync(path.join(__dirname, '..', 'extension'), ext, { recursive: true });
  for (const f of ['manifest.json', 'background.js']) {
    const file = path.join(ext, f);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll('http://localhost:8787', marlaSite.origin).replaceAll('https://www.revolico.com', adSite.origin));
  }
  const ctx = await chromium.launchPersistentContext(path.join(dir, 'profile'), {
    channel: 'chromium',
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--no-proxy-server'],
    viewport: { width: 900, height: 620 },
  });
  try {
    const marla = await ctx.newPage();
    await marla.goto(marlaSite.origin);
    assert.equal(await marla.evaluate(() => document.documentElement.dataset.marlaExtension), '1.1.0');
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
    console.log('Extension test passed');
  } finally {
    await ctx.close();
    marlaSite.close();
    adSite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
