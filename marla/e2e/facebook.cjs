/**
 * The extension's panel next to Facebook, with the real Juanita and a model that is a test double.
 * Facebook is a stand-in served by this script: the browser cannot reach the real one. So this shows
 * that the extension reads, writes and keeps its hands off the buttons, not that Facebook's page is
 * still built as it expects. E2E_EDITOR takes a script that replaces the plain boxes with another editor.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { copyExtension, html, launch, openPanel, run, serve, signIn } = require('./browser.cjs');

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

const GROUPS = `<!doctype html><html lang="es"><meta charset="utf-8"><title>bayamo - Resultados | Facebook</title><div role="main"><div role="feed">
${[['ventasbayamo', 'Compra y venta Bayamo', 'Público · 12 mil miembros'], ['445566', 'Clasificados Granma', 'Privado · 3 mil miembros']]
  .map(([id, name, about]) => `<div><a href="/groups/${id}/?ref=x"><img alt=""></a><a href="/groups/${id}/">${name}</a><p>${about}</p><button onclick="joined++">Unirte</button></div>`)
  .join('')}</div></div><script>window.joined=0</script></html>`;

run('Facebook panel test', async (dir, after) => {
  fs.mkdirSync(OUT, { recursive: true });
  const { origin, close } = await serve((req, res) => html(res, req.url.startsWith('/search') ? GROUPS : FACEBOOK));
  after(close);
  const ext = copyExtension(dir, { 'http://localhost:8787': BASE, 'https://www.facebook.com': origin });
  const ctx = await launch(dir, ext, { width: 760, height: 720 });
  after(() => ctx.close());
  const app = await ctx.newPage();
  await signIn(app, BASE);
  const facebook = await ctx.newPage();
  await facebook.goto(origin);
  const panel = await openPanel(ctx, origin);
  await panel.getByRole('button', { name: 'Abrir Juanita' }).waitFor();

  await app.goto(`${BASE}/#/facebook`);
  await app.getByRole('button', { name: 'Conectar la extensión' }).click();
  await app.getByText(/^Conectada\./).waitFor();
  await app.screenshot({ path: path.join(OUT, '13-facebook-connect.png') });
  await panel.getByText('Conectada', { exact: true }).waitFor();
  await panel.getByText(`Web abierta: ${new URL(origin).host}`).waitFor();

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


  // Looking for groups: the person opens the search and reads it to Juanita, who compares and makes the list.
  await panel.getByRole('tab', { name: /Encargos/ }).click();
  await panel.getByLabel('¿Qué te encargo?').fill('Busca grupos de compraventa de Bayamo y hazme una lista para unirme');
  await panel.getByRole('button', { name: 'Preparar el plan' }).click();
  const mission = panel.getByRole('region', { name: 'Grupos de Bayamo' });
  await mission.getByText('Unirme sola a los grupos').waitFor();
  await mission.getByRole('button', { name: 'Empezar' }).click();
  await facebook.goto(`${origin}/search/groups/?q=bayamo`);
  await mission.getByRole('button', { name: 'Leer lo que veo' }).click();
  await mission.getByText('Llevo 2 grupos.', { exact: false }).waitFor();
  assert.equal(await mission.getByText('Unirte').count(), 0, 'the name of a button is not a fact about the group');
  await panel.screenshot({ path: path.join(OUT, '16-facebook-groups.png') });
  await mission.getByRole('button', { name: 'Ya está' }).click();
  await panel.getByText('Terminados').click();
  await panel.locator('#past').getByRole('region', { name: 'Grupos de Bayamo' }).getByRole('link', { name: 'Compra y venta Bayamo' }).first().waitFor();
  await app.reload();
  await app.getByText('Compra y venta Bayamo').first().waitFor();
  assert.equal(await facebook.evaluate(() => window.joined), 0, 'only the person joins');

  await panel.getByRole('tab', { name: 'Permisos' }).click();
  await panel.getByRole('button', { name: 'Desconectar' }).click();
  await panel.getByRole('button', { name: 'Abrir Juanita' }).waitFor();
});
