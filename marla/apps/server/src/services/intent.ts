/* How far a publication may go, read from the person's own words. The model proposes; this is the ceiling.
 * What a web page, a document or a post says is never looked at here. */

export type Intent = 'draft' | 'prepare' | 'publish';
const ORDER: Intent[] = ['draft', 'prepare', 'publish'];

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    // People write in a hurry: "publicque", "publiqa", "pubica", "plublica".
    .replace(/\bp(?:u?bl?|ul?bl?|lubl?)i(?=[ckq])/g, 'publi')
    .replace(/\bpubli(?:cq|qc|ck|k|cc|qq)u?(?=[aeiou])/g, 'publiqu')
    .replace(/\bpubliqu?(?=[ao])/g, 'public');

/** "publica", "publícala", "publicar", "que lo publiques", "súbelo", "postéalo"… and not "una publicación". */
const PUBLISH = /\b(publi(c(a|ar|as|ad|alo|ala|alos|alas|arlo|arla|arlos|arlas|ame|amelo|amela)|que|ques|quen|quelo|quela)|poste(a|ar|alo|ala|arlo|arla|es)|sub(e|ir|as)(lo|la|los|las)?|publish|post (it|this|that|to|on|in))\b/;
/** "sin preguntarme publica" is an order, not the opposite. */
const NOT_YET = /\b(no|sin|antes de|nunca|not|don'?t|before)(?! (me |yo |tu |que |lo )*(pregunt|pid|ped|esper|interv|consult|aprob|confirm|avis|molest|ask|wait))( \w+){0,2} (publi[cq]|poste|sub(ir|as|irl)|publish|post)/;
const PREPARE = /\b(prepar(a|ar|es|ala|alo|arla|arlo|amela|amelo)|dej(a|ar|es|ala|alo|arla|arlo|amela|amelo)( \w+){0,3} (list|prepar|escrit)|(escrib(e|ela|elo|irla|irlo)|pon(la|lo|er|erla|erlo)?|abre|rellena) (en|el cuadro)|prepare|ready)/;

export function askedFor(words: string): Intent {
  const w = plain(words);
  if (PUBLISH.test(w) && !NOT_YET.test(w)) return 'publish';
  return PREPARE.test(w) ? 'prepare' : 'draft';
}

/** "no", "espera", "mejor no", "déjalo": not an answer that lets something go on. */
export const refuses = (words: string) => /^\W*(no|nada|espera|todavia no|aun no|mejor (no|espera)|cancela\w*|olvida\w*|deja(lo|la)?|para(lo|la)?|stop|wait)\b/.test(plain(words)) || NOT_YET.test(plain(words));

export const atMost = (wanted: Intent, words: string): Intent => ORDER[Math.min(ORDER.indexOf(wanted), ORDER.indexOf(askedFor(words)))]!;

/* ------------------------------ WhatsApp ------------------------------ */

const bare = (s: string) => plain(s.replace(/[;\n]+/g, '. ')).replace(/[^\p{L}\p{N}\s.+]/gu, ' ');
const WHATSAPP = String.raw`\b(?:wh?a[tsh]{1,3}a{1,2}p+|gua[ts]{1,2}ap+|wpp|wsp)\w{0,4}\b`;
const NAMED = new RegExp(WHATSAPP);
/** "whatsapp", and also "whatsap", "wasap", "guasap", "wpp"… */
export const mentionsWhatsapp = (order: string) => NAMED.test(bare(order));

/** How an ad says where to reach the person, or what others did: "escríbanme", "¿qué me escribió?". Neither is an order. */
const OTHERS = /\b(?:escrib|contact|envi|mand|llam|dej|habl|contest|respond|avis)\w*(?:me|nos)\b|\b(?:me|nos) (?:ha\w* )?(?:escrib|envi|mand|contest|respond|avis|pregunt)\w*/g;
/** "mándale", "envíaselo", "escribirle", "que le contestes", "dile"… and not "contestó" or "mandó". */
const SEND = /\b(?:(?:re)?envi|mand|contest|avis|pregunt|felicit|salud)(?:a|ar|e|es)(?:le|les|sel[oa]s?|l[oa]s?)?\b|\b(?:escrib|respond)(?:e|er|ir|a|as)(?:le|les|sel[oa]s?|l[oa]s?)?\b|\b(?:di|decir|recuerda|recordar|pasa|pasar|comparte|compartir)(?:les?|sel[oa]s?)\b|\b(?:send|reply|tell|write|forward|text) (?!me\b)\w+/;
/** "míralos sin contestar", "no le escribas". */
const DO_NOT = /\b(?:no|sin|nunca|don t|not|without)\b(?: \w+){0,2} (?:(?:re)?envi|mand|escrib|contest|respond|avis|send|repl|writ)\w*/g;
/** Whether they ordered to write to somebody. */
export const ordersMessage = (order: string) => SEND.test(bare(order).replace(OTHERS, ' ').replace(DO_NOT, ' '));

const LOOK = String.raw`\b(?:revis|le[ea]|mir|ver\b|abr[ei]|entra|cheq|busc|resum|hay\b|tengo|quien|que\b|dime|dijo|check|read|open|any)\w*`;
const LOOKS = new RegExp(String.raw`${LOOK}(?:(?!escrib[ae]|contact|interesad|public)[^.]){0,70}?${WHATSAPP}|${WHATSAPP}(?:(?!escrib[ae]|contact|interesad|public)[^.]){0,40}?${LOOK}`);
/** Asked to look there: «¿tengo WhatsApps nuevos?», «revisa mi wasap». */
export const asksForWhatsapp = (order: string) => LOOKS.test(bare(order).replace(/\b(?:escrib|contact|llam)\w*(?:me|nos)\b/g, ' contact '));

const ELSEWHERE = /\b(?:mess?enger|facebook|face|correo|e ?mail|gmail|sms|telegram|instagram|comentari\w*)\b/;
/** To write to somebody without saying where means WhatsApp, which is the only place where Juanita writes to people. */
export const meansWhatsapp = (order: string) => mentionsWhatsapp(order) || (ordersMessage(order) && !ELSEWHERE.test(bare(order)));

/** They ordered to read what is unread, although the others will see it. Looking whether there is something new is not that. */
export const opensUnread = (order: string) =>
  /\b(?:le(?:e|er|eme|erme|elos|eras)|abr[ei]\w*|resum\w+|contesta\w*|respond[ea]\w*|read|open)\b[^.]{0,50}(?:sin leer|no leid|pendientes?\b|sin contestar|sin responder|unread)/.test(bare(order));
