/** What the browser tests share: stand-in websites, and Chromium with a copy of the real extension. */
const { chromium } = require('playwright');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

/** A website served by the test. `handler` gets the request, its body and the response. */
exports.serve = async (handler) => {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c)).on('end', () => handler(req, res, body));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
};
exports.html = (res, page, status = 200) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(page);

/**
 * The same files as the real extension. `swap` points its addresses at the stand-ins, and `granted` adds sites
 * to the manifest as if the person had accepted Chrome's permission window, which a test cannot press.
 */
exports.copyExtension = (dir, swap, granted = [], files = ['manifest.json', 'api.js', 'background.js', 'front.js', 'composer.js']) => {
  const ext = path.join(dir, 'extension');
  fs.cpSync(path.join(__dirname, '..', 'extension'), ext, { recursive: true });
  for (const f of files) {
    const file = path.join(ext, f);
    let text = fs.readFileSync(file, 'utf8');
    for (const [from, to] of Object.entries(swap)) text = text.replaceAll(from, to);
    fs.writeFileSync(file, text);
  }
  const file = path.join(ext, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  manifest.host_permissions.push(...granted.map((o) => `${o}/*`));
  fs.writeFileSync(file, JSON.stringify(manifest));
  return ext;
};

const open = new Set();
/** What every page looked like when a test failed. */
const picture = async (name) => {
  const out = process.env.E2E_OUT || path.join(__dirname, 'output');
  const pages = [...open].flatMap((c) => c.pages());
  await Promise.all(pages.map((p, i) => p.screenshot({ path: path.join(out, `failed-${name.replace(/ /g, '-')}-${i}.png`), fullPage: true, timeout: 5000 }).catch(() => undefined)));
};

/** Chromium with the extension. It can only reach this machine. */
exports.launch = async (dir, ext, viewport) => {
  const ctx = await chromium.launchPersistentContext(path.join(dir, 'profile'), {
    channel: 'chromium',
    headless: !process.env.E2E_HEADED,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost', '--no-proxy-server'],
    viewport,
    locale: 'es-ES',
  });
  ctx.setDefaultTimeout(15_000);
  open.add(ctx);
  ctx.on('close', () => open.delete(ctx));
  return ctx;
};
exports.workerOf = async (ctx) => ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));

/** The panel in a tab of its own, next to the tab `front`: a side panel cannot be driven from a test. */
exports.openPanel = async (ctx, front) => {
  const worker = await exports.workerOf(ctx);
  const panel = await ctx.newPage();
  await panel.setViewportSize({ width: 400, height: 860 });
  await panel.addInitScript((url) => {
    const query = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = async (q) => {
      if (!q.active) return query(q);
      const me = await chrome.tabs.getCurrent();
      // Without permission for a site, Chrome does not tell its address either.
      return (await query({})).filter((t) => t.id !== me.id && (!t.url || t.url.startsWith(url))).slice(-1);
    };
  }, front);
  await panel.goto(`chrome-extension://${new URL(worker.url()).host}/panel.html`);
  return panel;
};

/**
 * What Juanita's sign says at the top of a tab, and where its button is. The page cannot see it, and neither can
 * the test from inside the page: it is read as Chrome's own tools do. Null when there is none.
 */
exports.signOf = async (ctx, page) => {
  const cdp = await ctx.newCDPSession(page).catch(() => null);
  if (!cdp) return null;
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    const find = (n, is) => (is(n) ? n : [...(n.children ?? []), ...(n.shadowRoots ?? [])].reduce((r, c) => r ?? find(c, is), null));
    const host = find(root, (n) => n.localName === 'juanita-sign');
    if (!host) return null;
    const words = (n) => (n.nodeType === 3 ? n.nodeValue : n.localName === 'style' ? '' : [...(n.children ?? []), ...(n.shadowRoots ?? [])].map(words).join(' '));
    const button = find(host, (n) => n.localName === 'button' && !n.attributes.includes('hidden'));
    const box = button && (await cdp.send('DOM.getBoxModel', { nodeId: button.nodeId })).model.content;
    return { text: words(host).replace(/\s+/g, ' ').trim().replace(/ Parar$/, ''), button: box && { x: (box[0] + box[4]) / 2, y: (box[1] + box[5]) / 2 } };
  } catch {
    return null; // the page changed meanwhile
  } finally {
    await cdp.detach().catch(() => undefined);
  }
};

exports.signIn = async (page, base) => {
  await page.goto(base);
  await page.getByLabel(/Correo/).fill('ana@example.com');
  await page.getByLabel(/Contraseña/).fill(process.env.E2E_PASSWORD || 'contraseña-muy-segura-1');
  await page.getByRole('button', { name: /Entrar|Iniciar sesión/ }).click();
  await page.getByRole('heading', { level: 1 }).waitFor();
};

/** The same person in another device. It takes the session that is open: signing in has a limit of ten each fifteen minutes. */
exports.sameSession = async (page, from, base) => {
  await page.context().addCookies(await from.cookies(base));
  await page.goto(base);
  await page.getByRole('heading', { level: 1 }).waitFor();
};

/** Runs a test with a temporary folder, and fails the process if it fails. */
exports.run = (name, fn) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marla-ext-'));
  const undo = [];
  void fn(dir, (f) => undo.unshift(f))
    .then(() => console.log(`${name} passed`))
    .catch(async (e) => {
      console.error(e);
      process.exitCode = 1;
      await picture(name);
    })
    .finally(async () => {
      for (const f of undo) await Promise.resolve(f()).catch(() => undefined);
      fs.rmSync(dir, { recursive: true, force: true });
      process.exit();
    });
};
