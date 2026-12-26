/**
 * End-to-end smoke test: real production build of the API + web app, real PostgreSQL,
 * a mock OpenAI-compatible model (mock-llm.cjs) and Chromium. Run via `bash e2e/run.sh`.
 * Fails on any uncaught page error or CSP violation.
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const BASE = process.env.E2E_BASE_URL || 'http://localhost:8790';
const LLM = process.env.E2E_LLM_URL || 'http://127.0.0.1:8799/v1';
const OUT = process.env.E2E_OUT || path.join(__dirname, 'output');
fs.mkdirSync(OUT, { recursive: true });

const step = async (name, fn) => {
  process.stdout.write(`• ${name} … `);
  const t0 = Date.now();
  await fn();
  console.log(`ok (${Date.now() - t0} ms)`);
};

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'es-ES', timezoneId: 'America/New_York' });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource: the server responded with a status of 4\d\d/.test(m.text())) problems.push(`console: ${m.text()}`);
  });
  page.on('dialog', (d) => void d.accept());
  page.setDefaultTimeout(15_000);
  /** Hash navigation is same-document: wait for the target page heading before asserting. */
  const go = async (hash, heading) => {
    await page.goto(`${BASE}/#${hash}`);
    await page.getByRole('heading', { name: heading, level: 1 }).waitFor();
  };

  /** What is folded, by its title. */
  const unfold = async (title) => {
    await page.locator('summary').filter({ hasText: title }).first().click();
  };

  try {
    await step('first run: register the owner account', async () => {
      await page.goto(BASE);
      await page.getByText('Primera vez').waitFor();
      await page.getByLabel('Tu nombre').fill('Ana Prueba');
      await page.getByLabel('Correo electrónico').fill('ana@example.com');
      await page.getByLabel('Contraseña').fill('contraseña-muy-segura-1');
      await page.getByRole('button', { name: 'Crear la cuenta principal' }).click();
      await page.getByRole('heading', { name: /Hola, Ana/ }).waitFor();
    });

    await step('home shows setup checklist and server-side scheduling note', async () => {
      await page.getByText('Primeros pasos').waitFor();
      await page.screenshot({ path: path.join(OUT, '01-home.png') });
    });

    await step('settings: add a local OpenAI-compatible provider and test it', async () => {
      await go('/settings#providers', 'Ajustes');
      await page.getByRole('button', { name: 'Añadir proveedor' }).click();
      const dlg = page.getByRole('dialog');
      await dlg.getByLabel('Tipo').selectOption('openai_compatible');
      await dlg.getByLabel('Modelo').fill('mock-model');
      await dlg.getByLabel('URL base').fill(LLM);
      await dlg.getByRole('button', { name: 'Guardar' }).click();
      await page.getByText('Local (los datos no salen de tu infraestructura)').waitFor();
      await page.getByRole('button', { name: 'Probar' }).first().click();
      await page.getByText(/Conexión correcta/).waitFor();
    });

    await step('assistant: message → tool call (create_task) → answer with provenance badges', async () => {
      await page.goto(`${BASE}/#/assistant`);
      await page.getByRole('button', { name: 'Nueva conversación' }).first().click();
      await page.getByLabel(/Escribe una orden/).fill('Crea una tarea para estudiar');
      await page.getByRole('button', { name: 'Enviar' }).click();
      await page.getByText('Creé la tarea', { exact: false }).waitFor({ timeout: 30_000 });
      await page.getByText('Verificado', { exact: true }).first().waitFor();
      await page.getByText('Sugerencia', { exact: true }).first().waitFor();
      await page.screenshot({ path: path.join(OUT, '02-assistant.png') });
    });

    await step('tasks: the task created by the agent is listed', async () => {
      await go('/tasks', 'Tareas');
      await page.locator('main').getByText('Estudiar para el examen de prueba', { exact: true }).waitFor();
    });

    await step('facebook: honest banner, group with capability indicators, assisted paste + analysis', async () => {
      await go('/facebook', 'Comunidades');
      await unfold('Lo que Facebook permite');
      await page.getByText(/retiró la API de Grupos/).first().waitFor();
      await page.getByLabel('Nombre').fill('Vecinos del barrio');
      await page.getByLabel(/Enlace del grupo/).fill('https://www.facebook.com/groups/vecinos-prueba');
      await page.getByRole('button', { name: 'Añadir', exact: true }).click();
      await unfold('Qué puede hacer Juanita en este grupo');
      await page.getByText('No disponible').first().waitFor();
      await page.getByRole('tab', { name: 'Pegar publicaciones' }).click();
      await page.getByLabel('Pegar publicaciones').fill('Luis: ¿Alguien sabe a qué hora abre la oficina?\n\nMarta: Perdí mi perro cerca del parque, es urgente');
      await page.getByRole('button', { name: 'Analizar' }).click();
      await page.getByText('¿Alguien sabe a qué hora abre la oficina?').waitFor();
      await page.getByText('Pregunta', { exact: true }).first().waitFor();
      await page.screenshot({ path: path.join(OUT, '03-facebook.png') });
    });

    await step('facebook: a group to join is a list of steps for the person, and not a place to publish yet', async () => {
      await page.getByLabel('Nombre').fill('Ventas de la zona');
      await page.getByLabel(/Enlace del grupo/).fill('https://www.facebook.com/groups/ventas-prueba');
      await page.getByLabel('¿Eres miembro?').selectOption('to_join');
      await page.getByRole('button', { name: 'Añadir', exact: true }).click();
      await page.getByRole('heading', { name: 'Entrar en este grupo' }).waitFor();
      await page.screenshot({ path: path.join(OUT, '03a-facebook-join.png'), fullPage: true });
    });

    await step('ads: written from the given facts, published only by the person', async () => {
      await go('/ads', 'Anuncios');
      await page.getByLabel('¿Qué vendes u ofreces?').fill('Bicicleta de montaña, rueda 26, frenos nuevos, un rayón en el cuadro, con casco');
      await page.getByLabel('Precio').fill('120 USD');
      await page.getByRole('button', { name: 'Escribir el anuncio' }).click();
      await page.getByRole('region', { name: 'Revolico' }).waitFor();
      if ((await page.getByLabel('Descripción').inputValue()).split('\n').length !== 3) throw new Error('the description lost its lines');
      await page.getByText('Hacerlo a mano').click();
      await page.getByRole('link', { name: 'Vecinos del barrio' }).waitFor();
      if (await page.getByRole('link', { name: 'Ventas de la zona' }).count()) throw new Error('offers a group they are not in');
      await page.getByLabel('Ya lo publiqué en Revolico').click();
      await page.waitForFunction(() => document.querySelector('section[aria-label="Revolico"] input[type=checkbox]')?.checked);
      await page.screenshot({ path: path.join(OUT, '03b-ads.png'), fullPage: true });
    });

    await step('publications: the text of the ad, a photo and a group; without the extension it says so', async () => {
      await page.getByRole('button', { name: 'Preparar publicación' }).click();
      const post = page.getByRole('region', { name: 'Publicación' });
      if (!(await post.getByLabel('Editar publicación').inputValue()).includes('120 USD')) throw new Error('the text did not arrive');
      await post.getByLabel('Dónde').locator('option', { hasText: 'Vecinos del barrio' }).waitFor({ state: 'attached' }); // the list arrives after the card
      const places = await post.getByLabel('Dónde').innerText();
      if (!places.includes('Vecinos del barrio') || places.includes('Ventas de la zona')) throw new Error(`the places are wrong: ${places}`);
      await post.getByLabel('Dónde').selectOption({ label: 'Vecinos del barrio' });
      const chooser = page.waitForEvent('filechooser');
      await post.getByRole('button', { name: 'Adjuntar fotografías' }).click();
      await (await chooser).setFiles([{ name: 'bici.gif', mimeType: 'image/gif', buffer: Buffer.from('R0lGODlhAQABAIAAAP8AAP///yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64') }]);
      await page.getByText('Borrador con fotos').first().waitFor();
      await post.getByText(/falta conectar la extensión de Chrome/).waitFor();
      if (await post.getByRole('button', { name: 'Publicar ahora' }).count()) throw new Error('offers to publish without a way to do it');
      const photo = await post.locator('img').first().getAttribute('src');
      const open = await fetch(`${BASE}${photo}`);
      const guessed = await fetch(`${BASE}${photo.replace(/s=[^&]+/, 's=x')}`);
      if (!open.ok || guessed.ok) throw new Error(`photo addresses: signed ${open.status}, guessed ${guessed.status}`);
      await page.screenshot({ path: path.join(OUT, '03c-publication.png'), fullPage: true });
    });

    await step('academic: Canvas demo data is clearly labelled and the dashboard loads', async () => {
      await go('/academic', 'Panel académico');
      await page.getByRole('button', { name: 'Probar con datos de demostración' }).click();
      await page.getByText(/Datos de demostración/).first().waitFor();
      await page.getByText('Entregas próximas (14 días)').waitFor();
      await page.getByRole('button', { name: 'Crear plan de estudio' }).click();
      await page.getByText(/tareas de preparación creadas/).waitFor();
      await page.screenshot({ path: path.join(OUT, '04-academic.png') });
    });

    await step('connectors: catalog shows maturity, Canvas demo account listed', async () => {
      await go('/connectors', 'Conexiones');
      await page.getByText('Probado con datos simulados').first().waitFor();
      await page.getByText('Canvas (demo)').waitFor();
    });

    await step('schedules: create a deadline monitor every 4 h', async () => {
      await go('/schedules', 'Revisiones programadas');
      await page.getByRole('button', { name: 'Nueva revisión' }).first().click();
      const dlg = page.getByRole('dialog');
      await dlg.getByLabel('Tipo').selectOption('deadline_monitor');
      await dlg.getByLabel('Frecuencia').selectOption('interval');
      await dlg.getByRole('button', { name: 'Cada 4 h' }).click();
      await dlg.getByRole('button', { name: 'Crear' }).click();
      await page.getByRole('heading', { name: 'Vigilar fechas límite' }).waitFor();
    });

    await step('emergency STOP pauses everything and resume restores it', async () => {
      await page.getByRole('button', { name: 'Agente activo' }).click(); // one touch from any page
      await page.getByRole('button', { name: 'PARAR TODO' }).click();
      await page.getByText('Parada de emergencia activa', { exact: false }).first().waitFor();
      await page.screenshot({ path: path.join(OUT, '05-stopped.png') });
      await page.getByRole('button', { name: 'Reanudar automatizaciones' }).first().click();
      await page.getByRole('button', { name: 'PARAR TODO' }).waitFor();
    });

    await step('claude: needs permission, talks with Sonnet, tests with Haiku and counts every cent', async () => {
      await go('/settings#providers', 'Ajustes');
      await page.getByRole('button', { name: 'Añadir proveedor' }).click();
      const dlg = page.getByRole('dialog');
      await dlg.getByLabel('Clave de API').fill('sk-ant-e2e-not-real');
      await dlg.getByRole('button', { name: 'Guardar' }).click();
      await page.getByText('Externo (los datos salen de tu servidor)').waitFor();
      await unfold('Privacidad');
      await page.getByLabel(/Autorizo enviar mi información/).click();
      await page.getByRole('button', { name: 'Probar' }).last().click();
      await page.getByText(/Conexión correcta \(claude-haiku-5-5\)/).waitFor();
      // Two turns: the second one carries the first, whose context has changed.
      await page.goto(`${BASE}/#/assistant`);
      await page.getByRole('button', { name: 'Nueva conversación' }).first().click();
      for (const text of ['Apunta la tarea del dentista', 'Y otra tarea igual']) {
        await page.getByLabel(/Escribe una orden/).fill(text);
        await page.getByRole('button', { name: 'Enviar' }).click();
        await page.getByText('Apunté la tarea del dentista.', { exact: false }).nth(text.startsWith('Y') ? 1 : 0).waitFor({ timeout: 30_000 });
      }
      await go('/ai', 'Uso de IA');
      // Haiku once and Sonnet four times: 0.00151 + 4 × 0.0301 = 0.12191.
      await page.getByText('0,12 USD', { exact: true }).first().waitFor();
      await page.getByRole('cell', { name: 'claude-sonnet-5-6' }).waitFor();
      await page.getByRole('cell', { name: 'conversación' }).waitFor();
      await page.screenshot({ path: path.join(OUT, '07-ai.png'), fullPage: true });
    });

    await step('activity timeline and audit log contain the session events', async () => {
      await go('/activity', 'Historial');
      await page.getByText('create_task', { exact: false }).first().waitFor();
      await page.getByRole('tab', { name: 'Auditoría' }).click();
      await page.getByText('auth.register').waitFor();
    });

    await step('home: an order in the box, its conversation, and the list of what was done', async () => {
      await go('/', /Hola, Ana/);
      await page.getByText('IA lista').waitFor();
      await page.getByText('Falta conectar el navegador').waitFor();
      await page.getByText('0,12 / 9,50 USD').waitFor();
      await page.screenshot({ path: path.join(OUT, '01-home.png') });
      await page.getByRole('button', { name: /Investigar tema/ }).click(); // leaves the order begun, and sends nothing
      const box = page.getByLabel(/Escribe una orden/);
      if (!(await box.inputValue()).startsWith('Investiga sobre')) throw new Error('the order was not written');
      await box.fill('Apunta la tarea del dentista');
      await page.getByRole('button', { name: 'Enviar' }).click();
      await page.getByText('Apunté la tarea del dentista.', { exact: false }).first().waitFor({ timeout: 30_000 });
      await go('/', /Hola, Ana/);
      await page.locator('main').getByRole('link', { name: /Apunta la tarea del dentista/ }).first().click();
      await page.getByRole('heading', { name: 'Apunta la tarea del dentista', level: 1 }).waitFor();
    });

    await step('every section of the menu opens, and its tabs', async () => {
      const menu = page.getByRole('navigation', { name: 'Menú' }).first();
      for (const [name, tabs] of [['Inicio'], ['Encargos'], ['Tareas', ['Estudios (Canvas)']], ['Comunidades'], ['Publicaciones', ['Anuncios']], ['Conversaciones'], ['Documentos'], ['Calendario', ['Mi día', 'Revisiones programadas']], ['Conexiones'], ['Estadísticas', ['Uso de IA', 'Historial']], ['Ajustes']]) {
        await menu.getByRole('link', { name, exact: true }).click();
        for (const tab of tabs ?? []) {
          await page.locator('main').getByRole('navigation', { name, exact: true }).getByRole('link', { name: tab, exact: true }).click();
          await page.locator('main').getByRole('heading', { level: 1 }).waitFor();
        }
      }
    });

    await step('language, look and logout are under the name', async () => {
      const me = page.getByRole('button', { name: /Ana Prueba/ });
      await me.click();
      await page.getByLabel('Aspecto').first().selectOption('light');
      if (await page.locator('html.dark').count()) throw new Error('still dark');
      await page.getByLabel('Aspecto').first().selectOption('dark');
      await page.getByLabel('Idioma').first().selectOption('en');
      await page.getByRole('link', { name: 'Conversations' }).first().waitFor();
      await page.getByLabel('Language').first().selectOption('es');
      await page.keyboard.press('Escape');
    });

    await step('phone: five buttons, and the rest behind «Más»', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await go('/', /Hola, Ana/);
      await page.screenshot({ path: path.join(OUT, '06-mobile.png') });
      const bar = page.getByRole('navigation', { name: 'Menú' }).last();
      if ((await bar.getByRole('link').count()) !== 5) throw new Error('the bar has more than five buttons');
      await bar.getByRole('link', { name: 'Más' }).click();
      for (const name of ['Tareas', 'Comunidades', 'Documentos', 'Calendario', 'Conexiones', 'Estadísticas', 'Ajustes']) await page.locator('main').getByRole('link', { name: new RegExp(`^${name}`) }).waitFor();
      await page.screenshot({ path: path.join(OUT, '06b-mobile-more.png') });
      await page.locator('main').getByRole('link', { name: /^Tareas/ }).click();
      await page.getByRole('heading', { name: 'Tareas', level: 1 }).waitFor();
    });

    await step('logout returns to the login screen', async () => {
      await go('/more', 'Más');
      await page.getByRole('button', { name: 'Cerrar sesión' }).click();
      await page.getByRole('button', { name: 'Iniciar sesión' }).waitFor();
    });
  } catch (err) {
    await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => undefined);
    console.log('FAILED');
    console.error(err);
    if (problems.length) console.error('Page problems:\n' + problems.join('\n'));
    await browser.close();
    process.exit(1);
  }
  await browser.close();
  if (problems.length) {
    console.error('Page problems:\n' + problems.join('\n'));
    process.exit(1);
  }
  console.log('E2E smoke passed');
})();
