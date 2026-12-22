/**
 * Minimal OpenAI-compatible and Anthropic (/v1/messages) server used ONLY by the end-to-end smoke test.
 * It is a test double: it never pretends to be a real provider in the app.
 * Behaviour: if the last message is from the user and tools are offered, it first calls
 * `create_task`; after the tool result it answers with provenance-tagged text.
 */
const http = require('node:http');

/** The panel next to Facebook asks for JSON. It answers with what it was given, so the test sees that it arrived. */
function forPanel(raw) {
  if (!raw.includes('mientras usa Facebook en su navegador')) return null;
  const read = /Marta Prueba/.test(raw) ? 'Marta pregunta por bicicletas.' : 'No he visto a Marta.';
  const extra = [/Publicaci[oó]n lejana/, /chat privado/].some((re) => re.test(raw)) ? ' He visto de más.' : '';
  const drafts = /Escr[ií]beme|Mejora/.test(raw.slice(raw.lastIndexOf('Lo que pide ahora'))) ? [{ label: 'Publicación', text: 'Vendo mi bicicleta por 120 USD. 🚲\n\n- Rueda 26\n- Con casco\n\n¿Te interesa?' }] : [];
  return JSON.stringify({ reply: read + extra, drafts });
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
  const content =
    body.tools && !answered && /tarea/i.test(JSON.stringify(body.messages[lastUser]))
      ? [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'tool_use', id: `toolu_${body.messages.length}`, name: 'create_task', input: { title: 'Llamar al dentista' } }]
      : [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'text', text: forPanel(JSON.stringify(body)) ?? (answered ? '[Verificado] Apunté la tarea del dentista.' : 'listo') }];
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
      if (/anuncios clasificados/.test(String(body.messages[0]?.content))) {
        // Raw line breaks inside the string, as small local models write them.
        const ad = '{"title":"Bicicleta de montaña rueda 26","description":"Frenos nuevos y casco incluido.\n- Rueda 26\n- Un rayón en el cuadro","category":"Bicicletas","facebook":"🚲 Vendo mi bicicleta por 120 USD. ¿Te interesa?"}';
        return send({ ...base, choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: ad } }] });
      }
      const text =
        forPanel(raw) ??
        (last.role === 'tool'
          ? '[Verificado] Creé la tarea "Estudiar para el examen de prueba". [Sugerencia] Empieza hoy con 30 minutos.'
          : 'listo');
      return send({ ...base, choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: text } }] });
    });
  })
  .listen(port, () => console.log(`mock LLM on ${port}`));
