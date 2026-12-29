import type { Approval } from '../generated/prisma/client.ts';

/* What an action is, where it lands and how serious it is. Decided by rules, never by the model. */

export type Risk = 'execute' | 'sensitive';

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Words of actions that delete, pay, share or change who has access. Each of those is approved on its own. */
const SENSITIVE =
  /\b(elimin|borr(?!ador)|delet|remov|quitar|erase|destroy|drop|vaciar|pag(ar|o|os|ue|a)\b|pay|compr(ar|a|o|e|as)\b|buy|purchas|checkout|orden(ar)? ahora|order now|place order|transfer|retir(ar|o)|withdraw|donar|donat|suscri|subscri|contrasena|password|clave|seguridad|security|cuenta\b|account|permis|permission|compart|share|invit|rol(es)?\b|role|admin|cerrar sesion|log ?out|sign ?out|desactiv|deactivat|acepto|i agree|firmar|sign (the )?contract|autoriz|authoriz)/;

export const isSensitiveLabel = (label: string) => SENSITIVE.test(plain(label));

/** The parts of an action that a bounded authorization has to match one by one. */
export interface Scope {
  service: string;
  action: string;
  target: string;
}

export function scopeOf(a: Pick<Approval, 'action' | 'payload' | 'destination'>): Scope {
  const p = (a.payload ?? {}) as Record<string, unknown>;
  const s = (k: string) => String(p[k] ?? '');
  switch (a.action) {
    case 'facebook_page.publish':
    case 'facebook_page.reply':
      return { service: 'facebook_pages', action: a.action, target: s('pageId') };
    case 'github.comment':
      return { service: 'github', action: a.action, target: `${s('owner')}/${s('repo')}` };
    case 'custom_rest.request':
      return { service: 'custom_rest', action: `${a.action}:${s('method').toUpperCase()}`, target: s('path') };
    case 'mcp.call':
      return { service: 'mcp', action: `${a.action}:${s('tool')}`, target: a.destination };
    case 'facebook_browser.publish':
      return { service: 'facebook_browser', action: a.action, target: a.destination };
    case 'whatsapp.send':
    case 'whatsapp.status':
      return { service: 'web.whatsapp.com', action: a.action, target: a.destination };
    case 'telegram.publish':
      return { service: 'telegram', action: a.action, target: s('chatId') };
    case 'browser.press':
      return { service: s('site'), action: `${a.action}:${plain(s('button'))}`, target: pathOf(s('page')) };
    default:
      return { service: a.action, action: a.action, target: a.destination };
  }
}

function pathOf(url: string) {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

export function riskOf(action: string, payload: Record<string, unknown>): Risk {
  switch (action) {
    case 'facebook_page.publish':
    case 'facebook_page.reply':
    case 'facebook_browser.publish':
    case 'whatsapp.send':
    case 'whatsapp.status':
    case 'telegram.publish':
    case 'github.comment':
      return 'execute';
    case 'campaign.publish':
      return 'sensitive'; // several places at once: each campaign is approved on its own
    case 'custom_rest.request':
      return String(payload.method).toUpperCase() === 'DELETE' || isSensitiveLabel(String(payload.path).replace(/\W+/g, ' ')) ? 'sensitive' : 'execute';
    case 'mcp.call':
      return isSensitiveLabel(String(payload.tool)) ? 'sensitive' : 'execute';
    case 'browser.press':
      return isSensitiveLabel(`${String(payload.button)} ${String(payload.formName ?? '')}`) ? 'sensitive' : 'execute';
    default:
      return 'sensitive'; // something new is serious until somebody says otherwise
  }
}
