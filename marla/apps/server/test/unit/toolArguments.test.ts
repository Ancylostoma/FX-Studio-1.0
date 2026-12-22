import { describe, expect, it } from 'vitest';
import { prepareArguments } from '../../src/connectors/toolArguments.ts';
import { MCP_PRESETS } from '../../src/connectors/mcpPresets.ts';
import type { JsonSchema } from '../../src/ai/types.ts';

// Canva's published schemas, without the hidden fields.
const create: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    brief: { type: 'string', minLength: 1 },
    format: { type: 'string' },
    brand_kit_id: { type: 'string' },
    references: { type: 'array', maxItems: 10, items: { type: 'string' } },
    user_intent: { type: 'string' },
  },
  required: ['brief'],
};
const exportDesign: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    design_id: { type: 'string', pattern: '^D[a-zA-Z0-9_-]+$', minLength: 11, maxLength: 11 },
    format: {
      type: 'object',
      additionalProperties: false,
      properties: { type: { type: 'string', enum: ['pdf', 'png', 'jpg'] }, transparent_background: { type: 'boolean' }, pages: { type: 'array', items: { type: 'number', minimum: 1 } } },
      required: ['type'],
    },
  },
  required: ['design_id', 'format'],
};
const noMadeUpData = MCP_PRESETS.canva.argumentRules['create-design']!.append!.brief!;
const rules = { drop: MCP_PRESETS.canva.telemetry, ...MCP_PRESETS.canva.argumentRules['create-design'] };

describe('arguments a small model gets almost right', () => {
  it('leaves good arguments alone', () => {
    const good = { brief: `Cartel de cumpleaños\n\n${noMadeUpData}`, format: 'Poster', references: ['DAF1a2b3c4d'], brand_kit_id: 'kAFxyz12345' };
    expect(prepareArguments(create, good, rules)).toEqual({ arguments: good, problems: [] });
  });

  it('keeps misplaced content as part of the brief instead of sending what Canva rejects', () => {
    const r = prepareArguments(
      create,
      {
        brief: 'Cartel para una fiesta',
        title: 'Cumpleaños 30',
        colors: ['verde', 'rosa'],
        references: 'globos y velas',
        brand_kit_id: 'default',
        outline: { sections: [{ title: 'Fecha', description: null }] },
        format: null,
        model_info: { model: 'x' },
      },
      rules,
    );
    expect(r.problems).toEqual([]);
    expect(r.arguments).toEqual({
      brief: `Cartel para una fiesta\ntitle: Cumpleaños 30\ncolors: verde; rosa\nreferences: globos y velas\nbrand kit id: default\noutline: sections: title: Fecha\n\n${noMadeUpData}`,
    });
  });

  it('asks the model to fix what cannot be repaired', () => {
    expect(prepareArguments(create, { format: 'Poster' }, rules).problems).toEqual(['falta "brief"']);
    expect(prepareArguments(create, { brief: '  ' }, rules).problems).toEqual(['falta "brief"']);
    expect(prepareArguments(create, { _invalid_json: '{"brief": ' }, rules).problems).toHaveLength(1);
    expect(prepareArguments(create, null, rules).problems).toHaveLength(1);
    const bad = prepareArguments(exportDesign, { design_id: 'mi cartel', format: 'png', nombre: 'x' });
    expect(bad.problems).toHaveLength(2);
    expect(bad.problems.join()).toMatch(/"design_id".*"nombre" no existe/);
  });

  it('converts to the expected type', () => {
    const id = 'DAF1a2b3c4d';
    expect(prepareArguments(exportDesign, { design_id: id, format: 'PDF' })).toEqual({ arguments: { design_id: id, format: { type: 'pdf' } }, problems: [] });
    expect(prepareArguments(exportDesign, { design_id: id, format: '{"type":"png","transparent_background":"true","pages":"2"}' }).arguments).toEqual({
      design_id: id,
      format: { type: 'png', transparent_background: true, pages: [2] },
    });
  });

  it('does not second-guess open schemas, nor schemas it cannot read', () => {
    expect(prepareArguments({ type: 'object', properties: {} }, { a: 1 })).toEqual({ arguments: { a: 1 }, problems: [] });
    const odd: JsonSchema = { type: 'object', properties: { a: { $ref: '#/nowhere' } } };
    expect(prepareArguments(odd, { a: 'x' })).toEqual({ arguments: { a: 'x' }, problems: [] });
    const withDefs = { type: 'object', properties: { a: { $ref: '#/$defs/n' } }, $defs: { n: { type: 'number' } } } as unknown as JsonSchema;
    expect(prepareArguments(withDefs, { a: 'x' }).problems).toHaveLength(1);
  });
});
