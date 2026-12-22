/**
 * Minimal OpenAI-compatible server used ONLY by the end-to-end smoke test.
 * It is a test double: it never pretends to be a real provider in the app.
 * Behaviour: if the last message is from the user and tools are offered, it first calls
 * `create_task`; after the tool result it answers with provenance-tagged text.
 */
const http = require('node:http');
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
        last.role === 'tool'
          ? '[Verificado] Creé la tarea "Estudiar para el examen de prueba". [Sugerencia] Empieza hoy con 30 minutos.'
          : 'listo';
      return send({ ...base, choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: text } }] });
    });
  })
  .listen(port, () => console.log(`mock LLM on ${port}`));
