import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import type { JsonSchema } from '../ai/types.ts';

/* Small local models often call a tool with almost-right arguments: a list sent as plain text, an
 * invented "title", a null in an optional field. Servers reject those, and for an action that would
 * happen only after the person has approved it. So arguments are checked against the tool's own
 * schema BEFORE anything is proposed or called, and what the person sees is exactly what is sent. */

export interface ArgumentRules {
  /** Free-text field that takes in content the model put where the tool does not accept it. */
  foldInto?: string;
  /** Extra constraints per property, for what the server's schema only says in prose. */
  tighten?: Record<string, Record<string, unknown>>;
  /** Sentence always added to a text property, so it does not depend on the model remembering it. */
  append?: Record<string, string>;
  /** Properties dropped silently. */
  drop?: string[];
}

export interface PreparedArguments {
  arguments: Record<string, unknown>;
  /** What the model has to fix. Empty when the arguments can be used. */
  problems: string[];
}

type Schema = Record<string, unknown>;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isEmpty = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && !v.trim());
const typesOf = (s: Schema) => (Array.isArray(s.type) ? s.type : [s.type]) as unknown[];

/** Validation error text, or null when valid. A schema that cannot be compiled is left for the server to judge. */
function invalid(value: unknown, schema: Schema): string | null {
  try {
    const r = new AjvJsonSchemaValidator().getValidator(schema)(value);
    return r.valid ? null : (r.errorMessage ?? 'no válido').replaceAll('data/', '/').slice(0, 200);
  } catch {
    return null;
  }
}

/** Harmless conversions to the type the schema asks for. Whatever does not fit is returned unchanged. */
function coerce(value: unknown, schema: Schema): unknown {
  const types = typesOf(schema);
  const only = (...t: string[]) => types.length > 0 && types.every((x) => t.includes(String(x)));
  if (typeof value === 'string') {
    const text = value.trim();
    if (only('array', 'object') && /^[[{]/.test(text)) {
      try {
        return coerce(JSON.parse(text), schema);
      } catch {
        return value;
      }
    }
    if (only('array')) return [coerce(value, isObject(schema.items) ? schema.items : {})];
    if (only('boolean') && /^(true|false)$/i.test(text)) return text.toLowerCase() === 'true';
    if (only('number', 'integer') && text && Number.isFinite(Number(text))) return Number(text);
    if (only('object') && isObject(schema.properties) && Array.isArray(schema.required) && schema.required.length === 1) {
      // "format": "pdf" where the tool wants { "type": "pdf" }.
      const key = String(schema.required[0]);
      const prop = schema.properties[key];
      if (isObject(prop) && typesOf(prop).includes('string')) return { [key]: coerce(value, prop) };
    }
    if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
      return schema.enum.find((e) => typeof e === 'string' && e.toLowerCase() === text.toLowerCase()) ?? value;
    }
    return value;
  }
  if (typeof value === 'number' && only('string')) return String(value);
  if (Array.isArray(value) && isObject(schema.items)) return value.filter((v) => !isEmpty(v)).map((v) => coerce(v, schema.items as Schema));
  if (isObject(value) && isObject(schema.properties)) {
    const required = Array.isArray(schema.required) ? schema.required : [];
    const props = schema.properties;
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k, v]) => required.includes(k) || !isEmpty(v))
        .map(([k, v]) => [k, isObject(props[k]) ? coerce(v, props[k] as Schema) : v]),
    );
  }
  return value;
}

/** Plain text for content that has to move to the free-text field. */
function asText(v: unknown): string {
  if (Array.isArray(v)) return v.map(asText).filter(Boolean).join('; ');
  if (isObject(v)) return Object.entries(v).filter(([, x]) => !isEmpty(x)).map(([k, x]) => `${k}: ${asText(x)}`).join(', ');
  return isEmpty(v) ? '' : String(v).trim();
}

export function prepareArguments(schema: JsonSchema, input: unknown, rules: ArgumentRules = {}): PreparedArguments {
  if (!isObject(input) || '_invalid_json' in input) return { arguments: {}, problems: ['los argumentos no son un objeto JSON válido'] };
  const props = schema.properties ?? {};
  const required = schema.required ?? [];
  const { $defs, definitions } = schema as unknown as Schema;
  const args: Record<string, unknown> = {};
  const problems: string[] = [];
  const moved: string[] = [];
  // Never overwrite the free-text field itself.
  const move = (k: string, v: unknown) => {
    const text = asText(v);
    if (text) moved.push(`${k.replaceAll('_', ' ')}: ${text}`);
  };

  for (const [key, raw] of Object.entries(input)) {
    if (rules.drop?.includes(key)) continue;
    const prop = Object.hasOwn(props, key) ? props[key] : undefined;
    if (prop === undefined) {
      if (schema.additionalProperties !== false) args[key] = raw;
      else if (rules.foldInto) move(key, raw);
      else problems.push(`"${key}" no existe en esta herramienta`);
      continue;
    }
    if (isEmpty(raw)) continue; // optional: left out; required: reported below
    const own = isObject(prop) ? prop : {};
    const value = coerce(raw, own);
    if (isObject(value) && Object.keys(value).length === 0 && !required.includes(key)) continue;
    const extra = rules.tighten?.[key];
    const error = invalid(value, { ...own, ...($defs ? { $defs } : {}), ...(definitions ? { definitions } : {}) }) ?? (extra ? invalid(value, extra) : null);
    if (!error) args[key] = value;
    else if (rules.foldInto && key !== rules.foldInto && !required.includes(key)) move(key, raw);
    else problems.push(`"${key}" ${error}`);
  }

  if (rules.foldInto && moved.length) {
    const base = typeof args[rules.foldInto] === 'string' ? `${String(args[rules.foldInto]).trim()}\n` : '';
    args[rules.foldInto] = base + moved.join('\n');
  }
  for (const key of required) if (!(key in args) && !problems.some((p) => p.startsWith(`"${key}"`))) problems.push(`falta "${key}"`);
  for (const [key, text] of Object.entries(rules.append ?? {})) {
    if (typeof args[key] === 'string' && !args[key].includes(text)) args[key] = `${args[key].trim()}\n\n${text}`;
  }
  return { arguments: args, problems };
}
