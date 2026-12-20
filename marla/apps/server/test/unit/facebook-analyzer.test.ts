import { describe, expect, it } from 'vitest';
import { analyzeText, contentHash, fixMojibake, parseImport, similarity, GROUP_CAPABILITIES } from '../../src/connectors/facebook.ts';

describe('community analyzer (rule based, no AI)', () => {
  it('detects questions including accented Spanish openers without "?"', () => {
    expect(analyzeText('Qué hora abre la biblioteca').isQuestion).toBe(true);
    expect(analyzeText('Dónde dejo los documentos').isQuestion).toBe(true);
    expect(analyzeText('¿Alguien sabe el horario?').isQuestion).toBe(true);
    expect(analyzeText('Anyone knows the schedule').isQuestion).toBe(true);
    expect(analyzeText('Gracias a todos por venir').isQuestion).toBe(false);
    expect(analyzeText('Quedamos el sábado').isQuestion).toBe(false); // "Qued..." is not "Qué"
  });

  it('flags urgency with accented words and categorises', () => {
    expect(analyzeText('Perdí mi cartera en el parque').urgent).toBe(true);
    expect(analyzeText('Es urgente, necesito ayuda').urgent).toBe(true);
    expect(analyzeText('Todo tranquilo hoy').urgent).toBe(false);
    expect(analyzeText('Vendo bicicleta en $50').category).toBe('venta');
    expect(analyzeText('¿Alguien conoce un buen dentista?').category).toBe('recomendación');
    expect(analyzeText('Taller de fotografía el jueves').category).toBe('evento');
    expect(analyzeText('Hola a todos').category).toBe('general');
  });

  it('flags likely spam and shouting, never deletes anything', () => {
    const spam = analyzeText('Gana dinero rápido con bitcoin, escribe al WhatsApp +5491112345678');
    expect(spam.flagged).toBe(true);
    expect(spam.flagReason).toMatch(/spam/);
    const shout = analyzeText('ESTO ES UNA VERGÜENZA NADIE RESPONDE NUNCA EN ESTE GRUPO');
    expect(shout.flagged).toBe(true);
    expect(analyzeText('Mensaje normal y educado').flagged).toBe(false);
  });

  it('measures similarity for repeated questions', () => {
    expect(similarity('¿Cuál es el horario de la biblioteca central?', 'Horario biblioteca central, ¿cuál es?')).toBeGreaterThan(0.45);
    expect(similarity('¿Cuál es el horario de la biblioteca?', 'Vendo mesa de madera')).toBeLessThan(0.2);
    expect(contentHash(' Hola  mundo ', 'Ana')).toBe(contentHash('hola mundo', 'ana'));
  });

  it('is honest about group capabilities', () => {
    expect(GROUP_CAPABILITIES.official.available).toBe(false);
    expect(GROUP_CAPABILITIES.official.reason).toMatch(/2024/);
  });
});

describe('authorized import parsing', () => {
  it('parses "Download Your Information" JSON with mojibake', () => {
    const dyi = JSON.stringify({
      group_posts_v2: [
        { timestamp: 1767225600, title: 'Ana publicó en Vecinos', data: [{ post: 'Â¿DÃ³nde queda la farmacia?' }] },
        { timestamp: 1767229200, data: [{ comment: { comment: 'En la esquina', author: 'Luis', timestamp: 1767229300 } }] },
      ],
    });
    const items = parseImport('your_posts.json', dyi);
    expect(items).toHaveLength(2);
    expect(items[0]!.content).toBe('¿Dónde queda la farmacia?');
    expect(items[0]!.postedAt!.toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(items[1]).toMatchObject({ author: 'Luis', kind: 'comment', content: 'En la esquina' });
    expect(fixMojibake('ya estÃ¡')).toBe('ya está');
    expect(fixMojibake('normal')).toBe('normal');
  });

  it('parses generic JSON, CSV (quoted fields) and plain text', () => {
    expect(parseImport('x.json', '[{"message":"Hola","from":{"name":"Eva"},"created_time":"2026-02-01T10:00:00Z"}]')[0]).toMatchObject({ content: 'Hola', author: 'Eva' });
    const csv = 'autor,contenido,fecha\nAna,"Hola, ¿qué tal?",2026-01-02\nLuis,"Dijo ""sí""",\n';
    const rows = parseImport('g.csv', csv);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ author: 'Ana', content: 'Hola, ¿qué tal?' });
    expect(rows[1]!.content).toBe('Dijo "sí"');
    expect(() => parseImport('g.csv', 'a,b\n1,2')).toThrow(/content/);
    const txt = parseImport('notas.txt', 'Ana: ¿A qué hora es la reunión?\n\nLuis: A las 8\n---\nSin autor aquí');
    expect(txt.map((t) => t.author ?? null)).toEqual(['Ana', 'Luis', null]);
  });
});
