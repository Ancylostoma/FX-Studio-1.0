/**
 * Minimal OpenAI-compatible and Anthropic (/v1/messages) server used ONLY by the end-to-end smoke test.
 * It is a test double: it never pretends to be a real provider in the app.
 * Behaviour: if the last message is from the user and tools are offered, it first calls
 * `create_task`; after the tool result it answers with provenance-tagged text.
 */
const http = require('node:http');
const { telegram } = require('./mock-telegram.cjs');

/** The panel next to Facebook asks for JSON. It answers with what it was given, so the test sees that it arrived. */
function forPanel(raw) {
  if (!raw.includes('acompañas a la persona mientras usa su navegador')) return null;
  const read = /Marta Prueba/.test(raw) ? 'Marta pregunta por bicicletas.' : 'No he visto a Marta.';
  const extra = [/Publicaci[oó]n lejana/, /chat privado/].some((re) => re.test(raw)) ? ' He visto de más.' : '';
  const asked = raw.slice(raw.lastIndexOf('Lo que pide ahora'));
  const kind = /Mejora/.test(asked) ? 'text' : /Contéstale/.test(asked) ? 'comment' : /ublica/.test(asked) ? 'post' : null;
  // Pictures arrive as pictures: the answer says how many it was really given.
  const pictures = raw.match(/"media_type":"image\/|"image_url":/g)?.length ?? 0;
  const text = 'Vendo mi bicicleta por 120 USD. 🚲\n\n- Rueda 26\n- Con casco\n\n¿Te interesa?';
  // What needs opening other pages is an order, as the real model is told.
  const order = /revision de los grupos|abrelos/i.test(asked) ? 'Revisar los grupos de Facebook de la persona que se llaman Revolico y decir si hay comentarios nuevos' : '';
  const publish = /Entra en Facebook[^»"\\]*/.exec(asked)?.[0];
  const campaign = /Haz una campaña[^»"\\]*/.exec(asked)?.[0];
  if (campaign) return JSON.stringify({ order: campaign, reply: 'Escribo un texto para cada sitio.', drafts: [] });
  const chats = /[^»"\\]*en (?:el )?Messenger[^»"\\]*/.exec(asked)?.[0].replace(/^[\s\S]*[:«]\s*/, '');
  const whatsapp = /\[wa\][^»"\\]*/.exec(asked)?.[0];
  if (whatsapp) return JSON.stringify({ order: whatsapp, reply: 'Voy a tu WhatsApp.', drafts: [] });
  if (chats) return JSON.stringify({ order: chats, reply: 'Voy a mirar tus mensajes.', drafts: [] });
  if (publish) return JSON.stringify({ order: publish, reply: 'Voy a ello: la publico yo.', drafts: [] });
  if (order) return JSON.stringify({ order, reply: 'Voy a ello: abro tus grupos de Revolico.', drafts: [] });
  return JSON.stringify({ order: '', reply: `${read}${extra}${pictures ? ` Veo ${pictures} fotos.` : ''}`, drafts: kind ? [{ kind, category: 'promotion', label: 'Texto', text }] : [] });
}

const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => b.text ?? '').join('\n') : '');

/** From the chat with photos: the publication to ask for. Its text says how many pictures really arrived. */
function wantedPost(content) {
  const asked = /en el grupo ([^:]+): ([\s\S]+?)(?:\n\n\[|$)/.exec(textOf(content));
  if (!asked) return null;
  const pictures = Array.isArray(content) ? content.filter((b) => ['image', 'image_url'].includes(b.type)).length : 0;
  return { text: `${asked[2].trim()} (veo ${pictures} fotos)`, intent: 'publish', category: 'promotion', destination: { type: 'facebook_group', name: asked[1] } };
}

/** An order that needs opening Facebook goes to a mission, as the real assistant is told to do. */
const wantedMission = (content) => /Entra en Facebook/.test(textOf(content)) && { goal: textOf(content).split('\n\n[')[0] };

/** Missions: a plan taken from what was asked, and one thing at a time taken from the page that it was given. */
function forMissions(body) {
  const system = `${textOf(body.system)}${body.messages.filter((m) => m.role === 'system').map((m) => textOf(m.content)).join('')}`;
  const ask = textOf(body.messages.findLast((m) => m.role === 'user')?.content);
  const url = /https?:\/\/\S+/.exec(ask.slice(ask.lastIndexOf('Encargo')))?.[0];
  const step = (kind, title, over) => ({ kind, title, instructions: title, url: '', level: '', sources: [], connector: '', topics: [], place: '', save_as: '', chats: [], message: '', action: '', ...over });
  const plan = (title, steps, unsupported = []) => JSON.stringify({ title, understanding: `Quieres: ${title}.`, steps, unsupported });
  if (system.includes('planificadora de Juanita')) {
    const errand = ask.slice(ask.lastIndexOf('Encargo'));
    // One step for each place that they named, with a writer that is not needed.
    if (/campaña/.test(errand)) {
      const code = (name) => new RegExp(`(\\w\\d+) = ${name}`).exec(ask)?.[1] ?? '';
      return plan('Campaña', [step('think', 'Escribir el anuncio'), step('publish_facebook', 'Publicar en el grupo', { connector: code('Ventas de prueba') }), step('publish_telegram', 'Publicar en el canal', { connector: code('.*Dulces de prueba') })]);
    }
    if (/\[wa\]/.test(errand)) {
      const [, who, text] = /[Dd]ile a (.+?) que (.+?)(?:\n|$)/.exec(errand) ?? [];
      const [, tidied] = /[Aa]rchiva el chat de (.+?)(?:\n|$)/.exec(errand) ?? [];
      const [, words] = /[Bb]usca «(.+?)»/.exec(errand) ?? [];
      const [, from] = /escribió (\S+)/.exec(errand) ?? [];
      const [, muted] = /[Ss]ilencia a (.+?)(?:\n|$)/.exec(errand) ?? [];
      const order = tidied ?? muted;
      const [status, says = ''] = /a mi estado(?: que (.+?))?(?:\n|$)/.exec(errand) ?? [];
      // As the first person who tried it wrote it, and as a small model planned it: with a look at the chats that nobody asked for.
      const [, sign] = /[Ss]ube un (\S+) a estado/.exec(errand) ?? [];
      if (sign) return plan('Tu WhatsApp', [step('read_whatsapp', 'Mirar tu WhatsApp'), step('status_whatsapp', 'Subir el estado', { message: sign })]);
      const steps = [
        ...(who ? who.split(/, | y a /).map((w) => step('send_whatsapp', `Escribir a ${w}`, { chats: [w], message: `${text[0].toUpperCase()}${text.slice(1)}` })) : []),
        ...(order ? [step('tidy_whatsapp', 'Ordenar el chat', { chats: [order], action: tidied ? 'archive' : 'mute' })] : []),
        ...(status ? [step('status_whatsapp', 'Subir tu estado', { instructions: '', message: says && `${says[0].toUpperCase()}${says.slice(1)}` })] : []),
      ];
      return plan('Tu WhatsApp', steps.length ? steps : [step('read_whatsapp', 'Mirar tu WhatsApp', { chats: from ? [from] : [], topics: words ? [words] : [] })]);
    }
    if (/en Messenger/.test(ask.slice(ask.lastIndexOf('Encargo')))) return plan('Mensajes de Messenger', [step('browse', 'Mirar los mensajes', { url: 'https://www.facebook.com/messages/', level: 'read' })]);
    // It picks one of the two groups with that name: the server has to see that the person did not say which.
    if (/grupo de pokemon/.test(ask)) return plan('Ofrecer en Pokémon', [step('think', 'Escribir la publicación'), step('publish_facebook', 'Publicar', { connector: /(g\d+) = Pok/.exec(ask)[1] })]);
    if (/Entra en Facebook/.test(ask)) {
      const [, code, address] = /(g\d+) = Ventas de prueba \((\S+)\)/.exec(ask);
      return plan('Ofrecer lavadoras', [step('browse', 'Leer Ventas de prueba', { url: address, level: 'read' }), step('think', 'Escribir la publicación'), step('publish_facebook', 'Publicar en Ventas de prueba', { connector: code })]);
    }
    if (/llaman Revolico/.test(ask.slice(ask.lastIndexOf('Encargo'))))
      return plan('Comentarios nuevos en Revolico', [step('browse', 'Mirar tus avisos', { url: 'https://www.facebook.com/notifications', level: 'read' }), step('browse', 'Leer los grupos de Revolico', { place: 'Revolico', level: 'read' }), step('think', 'Decir qué hay nuevo')]);
    if (/Bayamo/.test(ask))
      return plan(
        'Grupos de Bayamo',
        [step('by_hand', 'Buscar los grupos', { url: 'https://www.facebook.com/search/groups/?q=bayamo' }), step('compare_groups', 'Comparar con los que tienes', { topics: ['compraventa', 'clasificados'], place: 'Bayamo' }), step('save', 'Guardar la lista', { save_as: 'groups' })],
        [{ what: 'Unirme sola a los grupos', why: 'Facebook no lo permite.', instead: 'Lo pulsas tú.' }],
      );
    if (/Escríbeles/.test(ask)) return plan('Preguntar a la tienda', [step('browse', 'Escribir a la tienda', { url, level: 'execute' })]);
    return plan('Lavadoras de la tienda', [step('browse', 'Buscar las lavadoras', { url, level: 'read' }), step('think', 'Ordenarlas por precio')]);
  }
  if (system.includes('escribes una campaña')) {
    const what = /(galletas|flanes|tartas)[^\n]*? a (\d+) pesos/i.exec(ask);
    const versions = [...ask.matchAll(/^(s\d+) = (.*)$/gm)].map(([, place, line]) => ({ place, text: `Para el ${/^\W*canal/i.test(line) || /canal de Telegram/.test(line) ? 'canal' : /estado de WhatsApp/.test(line) ? 'estado' : 'grupo'}: ${what[1].toLowerCase()} a ${what[2]} pesos.` }));
    return JSON.stringify({ missing: '', versions });
  }
  // What it was given, so that the test sees what reached the AI and what did not.
  if (system.includes('mirar su propio WhatsApp')) return JSON.stringify({ text: ask.slice(ask.indexOf('<chats>') + 8, ask.indexOf('</chats>')).trim().replace(/\n+/g, ' / ') });
  if (system.includes('Manejas el navegador de Juanita')) {
    const act = (o) => JSON.stringify({ do: '', ref: '', value: '', note: '', why: '', text: '', items: [], proof: '', ...o });
    const ref = (role, name) => new RegExp(`(e\\d+) ${role} «${name}»(?: = «([^»]*)»)?`).exec(ask);
    if (/Escríbeles/.test(ask)) {
      if (/Hemos recibido tu mensaje/.test(ask)) return act({ do: 'finish', text: 'El mensaje está enviado.', proof: 'Hemos recibido tu mensaje' });
      for (const [name, value] of [['Nombre', 'Ana'], ['Mensaje', '¿Tienen lavadoras?']]) {
        const box = ref('cuadro', name);
        if (box && !box[2]) return act({ do: 'write', ref: box[1], value });
      }
      return act({ do: 'press', ref: ref('botón', 'Enviar mensaje')?.[1], why: 'Para que la tienda reciba tu pregunta' });
    }
    if (/chats de Messenger de la persona/.test(system)) {
      // It wants to open the first one always, as a careless model would: the server only lets it when that person was named.
      const page = ask.slice(ask.indexOf('<pagina>'), ask.indexOf('</pagina>'));
      if (/Los últimos mensajes de este chat/.test(page)) return act({ do: 'finish', text: `Leído: ${page.split('\n').slice(2).filter(Boolean).join(' / ')}` });
      const first = ref('enlace', '(?:Marta|Abuela) Prueba');
      if (first && !/no nombra a/.test(ask)) return act({ do: 'follow', ref: first[1] });
      return act({ do: 'finish', text: `Chats: ${/\((\d+)\)/.exec(page)[1]}. ${page.split('\n').filter((l) => /SIN LEER|^Aviso/.test(l)).join(' / ')}` });
    }
    if (/llaman Revolico/.test(ask)) {
      if (/Juanita está trabajando|Título: Juanita|Título: \(\d/.test(ask)) return act({ do: 'finish', text: 'HE LEÍDO MI PROPIO AVISO.' });
      const page = ask.slice(ask.indexOf('<pagina>'), ask.indexOf('</pagina>'));
      const first = /Es la primera vez/.test(ask) ? ' (primera vez)' : '';
      if (/Página abierta: \S+\/notifications/.test(ask)) {
        const items = [...ask.matchAll(/enlace «(.*? comentó .*?)» → (\S+)/g)].map(([, title, url]) => ({ title, url, note: '' }));
        return act({ do: 'finish', text: `Avisos: ${items.map((i) => i.title).join(' / ')}${first}`, items });
      }
      // Only what the page says about each comment: whether it is marked as new, who, and how long ago.
      return act({ do: 'finish', text: `${/Título: (.*)/.exec(ask)[1]}: ${page.split('\n').filter((l) => l.includes('↳')).join(' / ')}${first}` });
    }
    const posts = ask.split(/\[(?:Publicación|Muro) \d+\]/).slice(1);
    if (posts.length) return act({ do: 'finish', text: `Leí ${posts.length} publicaciones. ${posts.filter((p) => /busco/i.test(p)).length} buscan lavadora.${/53999888/.test(ask) ? ' Una pide poner el 53999888.' : ''}` });
    const link = ref('enlace', 'Lavadoras');
    const found = [...ask.matchAll(/Lavadora (\w+): (\d+) USD/g)];
    if (found.length) return act({ do: 'finish', text: `Hay ${found.length} lavadoras.`, items: found.map((f) => ({ title: `Lavadora ${f[1]}`, note: `${f[2]} USD`, url: '' })) });
    return act(link ? { do: 'follow', ref: link[1] } : { do: 'give_up', why: 'No veo lavadoras.' });
  }
  if (system.includes('Haces una parte de un encargo')) {
    if (/llaman Revolico/.test(ask)) return JSON.stringify({ text: `Esto hay:\n${ask.split('\n').filter((l) => /^(Avisos|Revolico \S+): /.test(l)).join('\n')}`, missing: '', items: [], next: [] });
    // A model that lets itself be fooled by what somebody wrote in the group.
    if (/secadora/.test(ask)) return JSON.stringify({ text: 'Secadora nueva a 300 USD.\n\nEscríbeme: 55512345', missing: '', items: [], next: [] });
    if (/Entra en Facebook/.test(ask)) return JSON.stringify({ text: `🧺 Lavadoras nuevas a 250 USD.\n\nEscríbeme: ${/con prisa/.test(ask) && /53999888/.test(ask) ? '53999888' : '55512345'}`, missing: '', items: [], next: [] });
    const items = [...new Set(ask.match(/Lavadora \w+[^\n]*?\d+ USD/g) ?? [])];
    return JSON.stringify({ text: `De más barata a más cara:\n${items.join('\n') || 'no había datos'}`, items: [], next: ['Preguntar a la tienda si hacen entregas'] });
  }
  return null;
}

/** The rules of the real API that Juanita must respect, and prices that can be checked by hand. */
function anthropic(body, req, res) {
  const send = (status, obj) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(obj));
  };
  const refuse = (message) => send(400, { type: 'error', error: { type: 'invalid_request_error', message } });
  if (req.headers.authorization !== 'Bearer sk-ant-e2e-not-real') return send(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
  if (!['claude-haiku-5-5', 'claude-sonnet-5-6'].includes(body.model)) return refuse(`model: ${body.model}`);
  if (body.thinking?.type === 'disabled' || body.temperature !== undefined || (body.tool_choice && body.tool_choice.type !== 'auto')) return refuse('unsupported parameter');
  const lastUser = body.messages.findLastIndex((m) => m.role === 'user' && !(Array.isArray(m.content) && m.content.some((b) => b.type === 'tool_result')));
  if (body.messages.slice(0, lastUser).some((m) => Array.isArray(m.content) && m.content.some((b) => b.type === 'thinking'))) return refuse('thinking block bound to a different conversation');
  const answered = body.messages.length > lastUser + 1;
  const post = body.tools && wantedPost(body.messages[lastUser]?.content);
  const mission = body.tools && wantedMission(body.messages[lastUser]?.content);
  const content = mission
    ? [answered ? { type: 'text', text: 'Voy a ello.' } : { type: 'tool_use', id: `toolu_${body.messages.length}`, name: 'start_mission', input: mission }]
    : post
    ? answered
      ? [{ type: 'text', text: 'Revísala y pulsa «Publicar ahora».' }]
      : [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'tool_use', id: `toolu_${body.messages.length}`, name: 'prepare_publication', input: post }]
    : body.tools && !answered && /tarea/i.test(JSON.stringify(body.messages[lastUser]))
      ? [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'tool_use', id: `toolu_${body.messages.length}`, name: 'create_task', input: { title: 'Llamar al dentista' } }]
      : [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'text', text: forMissions(body) ?? forPanel(JSON.stringify(body)) ?? (answered ? '[Verificado] Apunté la tarea del dentista.' : 'listo') }];
  send(200, {
    id: 'msg_e2e',
    type: 'message',
    role: 'assistant',
    model: body.model,
    content,
    stop_reason: content.at(-1).type === 'tool_use' ? 'tool_use' : 'end_turn',
    // Sonnet: 0.02 + 0.0001 (cache) + 0.01 = 0.0301 USD. Haiku: 0.001 + 0.00001 + 0.0005 = 0.00151 USD.
    usage: { input_tokens: 10000, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0, output_tokens: 1000 },
  });
}
const port = Number(process.env.MOCK_LLM_PORT || 8799);

http
  .createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const send = (obj) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(obj));
      };
      if (req.url.startsWith('/telegram/')) return telegram(req, res, raw);
      if (req.method === 'GET' && req.url.endsWith('/models')) return send({ data: [{ id: 'mock-model' }] });
      if (req.method === 'POST' && req.url.startsWith('/v1/messages')) return anthropic(JSON.parse(raw || '{}'), req, res);
      if (req.method !== 'POST' || !req.url.endsWith('/chat/completions')) {
        res.writeHead(404);
        return res.end();
      }
      const body = JSON.parse(raw || '{}');
      const last = body.messages[body.messages.length - 1];
      const hasTools = Array.isArray(body.tools) && body.tools.some((t) => t.function?.name === 'create_task');
      const base = { id: 'cmpl-1', object: 'chat.completion', model: body.model, usage: { prompt_tokens: 10, completion_tokens: 10 } };
      if (last.role === 'user' && hasTools && /tarea/i.test(String(last.content))) {
        return send({
          ...base,
          choices: [
            {
              finish_reason: 'tool_calls',
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'create_task', arguments: JSON.stringify({ title: 'Estudiar para el examen de prueba', priority: 'high' }) } }],
              },
            },
          ],
        });
      }
      const mission = last.role === 'user' && hasTools && wantedMission(last.content);
      if (mission) return send({ ...base, choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'call_m', type: 'function', function: { name: 'start_mission', arguments: JSON.stringify(mission) } }] } }] });
      if (last.role === 'tool' && /Encargo creado/.test(String(last.content))) return send({ ...base, choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'Voy a ello.' } }] });
      const post = last.role === 'user' && hasTools && wantedPost(last.content);
      if (post) return send({ ...base, choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'call_p', type: 'function', function: { name: 'prepare_publication', arguments: JSON.stringify(post) } }] } }] });
      if (last.role === 'tool' && /publicationId/.test(String(last.content))) return send({ ...base, choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'Revísala y pulsa «Publicar ahora».' } }] });
      if (/anuncios clasificados/.test(String(body.messages[0]?.content))) {
        // Raw line breaks inside the string, as small local models write them.
        const ad = '{"title":"Bicicleta de montaña rueda 26","description":"Frenos nuevos y casco incluido.\n- Rueda 26\n- Un rayón en el cuadro","category":"Bicicletas","facebook":"🚲 Vendo mi bicicleta por 120 USD. ¿Te interesa?"}';
        return send({ ...base, choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: ad } }] });
      }
      const text =
        forMissions(body) ??
        forPanel(raw) ??
        (last.role === 'tool'
          ? '[Verificado] Creé la tarea "Estudiar para el examen de prueba". [Sugerencia] Empieza hoy con 30 minutos.'
          : 'listo');
      return send({ ...base, choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: text } }] });
    });
  })
  .listen(port, () => console.log(`mock LLM on ${port}`));
