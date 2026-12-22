/**
 * The extension's panel next to Facebook, with the real Juanita and a model that is a test double.
 * Facebook is a stand-in served by this script: the browser cannot reach the real one. So this shows
 * that the extension reads, writes and keeps its hands off the buttons, not that Facebook's page is
 * still built as it expects. E2E_EDITOR takes a script that replaces the plain boxes with another editor.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const BASE = process.env.E2E_BASE_URL || 'http://localhost:8790';
const OUT = process.env.E2E_OUT || path.join(__dirname, 'output');
const EDITOR = process.env.E2E_EDITOR ? fs.readFileSync(process.env.E2E_EDITOR, 'utf8') : '';
const TEXT = 'Vendo mi bicicleta por 120 USD. 🚲\n\n- Rueda 26\n- Con casco\n\n¿Te interesa?';
const flat = (s) => s.replace(/\s+/g, ' ').trim();

const post = (n, who, text, extra = '') => `<div aria-posinset="${n}"><h3>${who}</h3><p><span>a</span>
<span>b</span></p><p>${text}</p><button>Me gusta</button> <button>Comentar</button> <button>Compartir</button>${extra}</div>`;
const FACEBOOK = `<!doctype html><html lang="es"><meta charset="utf-8"><title>(3) Ventas de prueba | Facebook</title>
<style>body{margin:0;font:15px system-ui;background:#f0f2f5}[role=main]{width:480px;margin:16px}[role=feed]>*{background:#fff;border-radius:10px;padding:14px;margin-bottom:14px}
.box{border:1px solid #bbb;border-radius:18px;padding:8px 12px;min-height:20px;white-space:pre-wrap}[role=dialog]{position:fixed;left:60px;top:70px;width:400px;background:#fff;border-radius:10px;padding:16px;box-shadow:0 8px 40px #0005}
#chat{position:fixed;right:8px;bottom:0;width:190px;background:#fff;padding:8px}</style>
<div role="main"><div role="feed"><div><button id="new">Escribe algo...</button></div>
${post(1, 'Marta Prueba', '¿Alguien vende una bicicleta rueda 26?', '<div class="box" contenteditable="true" role="textbox" aria-label="Escribe un comentario público…"></div>')}
${post(2, 'Pedro Prueba', 'Se vende refrigerador en buen estado, 200 USD.')}<div style="height:1500px"></div>${post(3, 'Luis Prueba', 'Publicación lejana, fuera de la pantalla.')}</div></div>
<div id="chat"><p>Ana: esto es un chat privado</p><div class="box" contenteditable="true" role="textbox" aria-label="Mensaje">chat privado a medias</div></div>
<div role="dialog" hidden aria-label="Crear publicación"><p>Crear publicación</p><div class="box" contenteditable="true" role="textbox" aria-label="Escribe algo…"></div><button id="publish">Publicar</button></div>
<script>window.published=0;window.faked=0;window.pastes=0;
for(const t of ['click','keydown','keyup','scroll'])addEventListener(t,e=>{if(!e.isTrusted)faked++},true);
document.getElementById('new').onclick=()=>document.querySelector('[role=dialog]').hidden=false;document.getElementById('publish').onclick=()=>published++;</script>
<script>${EDITOR || `for(const b of document.querySelectorAll('.box'))b.addEventListener('paste',e=>{pastes++;e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'))})`}</script></html>`;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marla-fb-'));
  const server = http.createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(FACEBOOK));
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const origin = `http://127.0.0.1:${server.address().port}`;

  // The same files as the real extension, pointed at the test server and at the stand-in.
  const ext = path.join(dir, 'extension');
  fs.cpSync(path.join(__dirname, '..', 'extension'), ext, { recursive: true });
  for (const f of ['manifest.json', 'background.js', 'panel.js']) {
    const file = path.join(ext, f);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll('http://localhost:8787', BASE).replaceAll('https://www.facebook.com', origin));
  }
  const ctx = await chromium.launchPersistentContext(path.join(dir, 'profile'), {
    channel: 'chromium',
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost', '--no-proxy-server'],
    viewport: { width: 760, height: 720 },
    locale: 'es-ES',
  });
  ctx.setDefaultTimeout(10_000);
  try {
    const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
    const app = await ctx.newPage();
    await app.goto(BASE);
    await app.getByLabel(/Correo/).fill('ana@example.com');
    await app.getByLabel(/Contraseña/).fill(process.env.E2E_PASSWORD || 'contraseña-muy-segura-1');
    await app.getByRole('button', { name: /Entrar|Iniciar sesión/ }).click();
    await app.getByRole('heading', { level: 1 }).waitFor();

    const facebook = await ctx.newPage();
    await facebook.goto(origin);
    // The panel in a tab of its own, told which tab is the one next to it: a side panel cannot be driven from here.
    const tabId = await worker.evaluate((url) => chrome.tabs.query({}).then((all) => all.find((t) => t.active && !t.url?.startsWith(url))?.id), BASE);
    const panel = await ctx.newPage();
    await panel.setViewportSize({ width: 380, height: 720 });
    await panel.goto(`chrome-extension://${new URL(worker.url()).host}/panel.html`);
    await panel.evaluate((id) => (chrome.tabs.query = async () => [{ id }]), tabId);
    await panel.getByRole('button', { name: 'Abrir Juanita' }).waitFor();

    await app.goto(`${BASE}/#/facebook`);
    await app.getByRole('button', { name: 'Conectar la extensión' }).click();
    await app.getByText(/^Conectada\./).waitFor();
    await app.screenshot({ path: path.join(OUT, '13-facebook-connect.png') });

    // Reading: what is on the screen, and neither what is below nor the private chat.
    await panel.getByRole('button', { name: 'Revisar lo que veo' }).click();
    await panel.getByText('Marta pregunta por bicicletas.', { exact: true }).waitFor();
    const seen = await panel.locator('details pre').textContent();
    assert.match(seen, /Pedro Prueba/);
    assert.doesNotMatch(seen, /lejana|privado|Me gusta|^a b/m);

    // Writing: only in a box that the person opened.
    await panel.getByRole('button', { name: 'Escribir una publicación' }).click();
    await panel.keyboard.type('vendo mi bicicleta');
    assert.equal(await panel.getByLabel('Qué necesitas').inputValue(), 'Escríbeme una publicación: vendo mi bicicleta');
    await panel.keyboard.press('Enter');
    const draft = panel.getByRole('region', { name: 'Publicación' });
    await draft.getByRole('button', { name: 'Escribir en Facebook' }).click();
    await draft.getByText(/Primero haz clic en el cuadro/).waitFor();
    await facebook.getByRole('button', { name: 'Escribe algo...' }).click();
    await draft.getByRole('button', { name: 'Escribir en Facebook' }).click();
    await draft.getByText('Escrito en «Escribe algo…».', { exact: false }).waitFor();
    const box = facebook.getByRole('textbox', { name: 'Escribe algo…' });
    assert.equal(flat(await box.innerText()), flat(TEXT));

    // Correcting: it sees what is in the box and replaces it, once.
    await draft.getByRole('textbox').fill('Texto corregido');
    await draft.getByRole('button', { name: 'Escribir en Facebook' }).click();
    await facebook.waitForFunction(() => document.querySelector('[role=dialog] .box').innerText.trim() === 'Texto corregido');
    await panel.getByRole('button', { name: 'Mejorar lo que escribo' }).click();
    await panel.getByRole('region', { name: 'Publicación' }).nth(1).waitFor();
    assert.equal(flat(await panel.locator('details pre').nth(2).textContent()), 'En tu cuadro: Texto corregido', 'the posts of others stay out of it');
    await panel.getByText('No he visto a Marta.', { exact: true }).waitFor();

    assert.deepEqual(await facebook.evaluate(() => [window.published, window.faked, scrollY]), [0, 0, 0], 'it must never click, press keys, scroll or publish');
    await panel.screenshot({ path: path.join(OUT, '14-facebook-panel.png') });
    await facebook.screenshot({ path: path.join(OUT, '15-facebook-page.png') });

    await panel.getByRole('button', { name: 'Desconectar' }).click();
    await panel.getByRole('button', { name: 'Abrir Juanita' }).waitFor();
    console.log('Facebook panel test passed');
  } finally {
    await ctx.close();
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
