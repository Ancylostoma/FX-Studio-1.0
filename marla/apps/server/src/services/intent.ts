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

/** "lanza la campaña", "publica", "publícala", "publicar", "que lo publiques", "súbelo", "postéalo"… and not "una publicación". */
const PUBLISH = /\b(publi(c(a|ar|as|ad|alo|ala|alos|alas|arlo|arla|arlos|arlas|ame|amelo|amela)|que|ques|quen|quelo|quela)|poste(a|ar|alo|ala|arlo|arla|es)|sub(e|ir|as)(lo|la|los|las)?|lanz(a|ar|ame|es)( \w+){0,3} campana|publish|launch|post (it|this|that|to|on|in))\b/;
/** "sin preguntarme publica" is an order, not the opposite. */
const NOT_YET = /\b(no|sin|antes de|nunca|not|don'?t|before)(?! (me |yo |tu |que |lo )*(pregunt|pid|ped|esper|interv|consult|aprob|confirm|avis|molest|ask|wait))( \w+){0,2} (publi[cq]|poste|sub(ir|as|irl)|lanz|publish|launch|post)/;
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
/** The same said in other ways: "redáctale", "cuéntale", "hazle un mensaje", "redacta un mensaje a Luis", "un mensaje a Luis que diga…". */
const SEND_TOO = new RegExp(
  [
    String.raw`\b(?:redact|inform|comunic|notific|cuent|explic|confirm|aclar|invit|pid|ofrec|agradec)(?:a|ar|e|es|ir|er)les?\b`,
    String.raw`\b(?:ha(?:z|ga|cer)|pon(?:er|ga)?|deja|dejar|echa|echar|tira|tirar)les? (?:\w+ )?(?:mensaj\w*|recado|${WHATSAPP})`,
    String.raw`\bredact(?:a|ar|es)\b(?: \w+){0,3} (?:mensajes?|${WHATSAPP})(?: \w+){0,3}? (?:a|al|para) (?!(?:(?:el|la|los|las|mis?|un|una) )?(?:grupos?|anuncios?|publicaci\w*|post|paginas?|perfil|muro|clientes?|revolico|vender|anunciar|ofrecer|publicar|promocionar|buscar)\b)\w+`,
    String.raw`^\W*(?:un |otro )?(?:mensaje|${WHATSAPP}) (?:a|al|para) \w+(?: \w+){0,3}? (?:que diga|diciendo)\b`,
  ].join('|'),
);
/** "escríbelo pero no lo mandes", "sin enviarlo", "enséñamelo antes", "redacta un borrador": having it written is not sending it. */
const NOT_OUT = /\b(?:no|nunca) (?:se |me )?l[oa]s? (?:(?:re)?envies|mandes|escribas)\b|\b(?:no|nunca) (?:(?:re)?envies|mandes) (?:nada|todavia|aun|hasta)\b|\b(?:sin|antes de) (?:(?:re)?enviar|mandar)(?:sel[oa]s?|l[oa]s?)\b|\b(?:ensena|muestra)mel[oa]s?\b|\bdejame ver\w*\b|\b(?:redact|escrib|prepar|haz|hac)\w*(?: \w+){0,3} borrador\b|\b(?:en|como|de) borrador\b/;

/** What people mean to write when they order it. */
const RIGHT = 'escribe escribir escribas escribele escribeles escribirle escribeselo envia enviar envies enviale enviales enviarle envialo envialos enviaselo enviarselo manda mandar mandes mandale mandales mandarle mandalo mandaselo mandarselo contesta contestar contestale contestarle responde responder respondele responderle redacta redactar redactale avisale avisarle preguntale preguntarle felicitale saludale recuerdale informale comunicale cuentale explicale confirmale pasale dile diles decirle mensaje'.split(' ');
/** Any form of those verbs, well written: "enviarlo", "mandas". It stays as it is. */
const WELL = /^(?:(?:re)?envi|mand|contest|respond|escrib|redact|avis|pregunt|recuerd|cuent|pas)(?:a|as|an|ar|e|es|en|er|ir|o|io|ia|ando|endo|iendo|ado|ido)(?:me|te|se|nos)?(?:l[aeo]s?)?$/;
/** Slips that are more than one letter away. */
const SLIPS: Record<string, string> = { escrible: 'escribele', esrible: 'escribele', escribile: 'escribele', mandle: 'mandale', dle: 'dile', dlie: 'dile', dille: 'dile', diele: 'dile', mnsaje: 'mensaje', msj: 'mensaje', msg: 'mensaje' };
/** One letter missing, left over, changed, or two in the wrong order. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
/** "esribele", "madale", "evnia" are what they seem. The end of the word has to be right, or "escribió", "mando" and "envío", which
 * are not orders, would become one. */
const hurried = (s: string) =>
  s.replace(/[a-z]{3,}/g, (w) => {
    if (SLIPS[w]) return SLIPS[w]!;
    if (w.length < 5 || RIGHT.includes(w) || WELL.test(w)) return w;
    return RIGHT.find((r) => r.length > 4 && w.slice(-2) === r.slice(-2) && (w[0] === r[0] || (w[0] === r[1] && w[1] === r[0])) && oneSlip(w, r)) ?? w;
  });
const quotes = /[«"“][^»"”]*[»"”]/g;

/** Whether they ordered to write to somebody, and not only to have it written. */
export function ordersMessage(order: string): boolean {
  if (NOT_OUT.test(hurried(bare(order.replace(quotes, ' '))))) return false;
  const said = hurried(bare(order)).replace(OTHERS, ' ').replace(DO_NOT, ' ');
  return SEND.test(said) || SEND_TOO.test(said);
}

/** Their own status, which their contacts see for a day. Not "en buen estado", "el estado de mi pedido" nor "mi estado de cuenta". */
const ELSE_STATUS = String.raw`(?! (?:de |en )?(?:mi |el )?(?:cuenta|salud|animo|civil|facebook|face|instagram|telegram|excelente|impecable|perfecto|muy|fisico|unidos)\b)`;
/** Slips of people who write in a hurry: "mi esatdo", "mie stado", "miestado", "estad ode whatsapp", "un estatus", "suve". */
const about = (order: string) =>
  bare(order)
    .replace(/\bestatus\b/g, 'estado')
    .replace(/\bestad o(?=(?:de|del|que|con|en)?\b)/g, 'estado ')
    .replace(/\b(?:e stado|es tado|est ado|esta do|esatdo|estdao|estaod|etsado|setado|estdo|esatod|estadp|estadi|estafo)(s?)\b/g, 'estado$1')
    .replace(/\b(mis?|al|el|de|un) ?(?:e ?)?stado(s?)\b/g, '$1 estado$2')
    .replace(/\bmie stado(s?)\b/g, 'mi estado$1')
    .replace(/\b(mis?|al|un)(estados?)\b/g, '$1 $2')
    .replace(/\b(?:suve|sueb|sbue|usbe|zube|suube)(?=(?:me)?(?:l[oa]s?)?\b)/g, 'sube')
    .replace(/ +/g, ' ');
const MY_STATUS = String.raw`(?:\b(?:mis?|una?|unos|otro|nuevo|al|como|de|para|my) (?:estados?|status)\b${ELSE_STATUS}|\b(?:a|en|por) (?:los )?estados\b${ELSE_STATUS}|\ba estado\b${ELSE_STATUS}|\ben estado(?= *(?:$|\.))|\b(?:el|los) estados?\b(?! del?\b)${ELSE_STATUS}|\b(?:estados?|historias?) (?:de|del|en)(?: mi| el)? ${WHATSAPP}|${WHATSAPP} status\b)`;
const POST = String.raw`\b(?:sub(?:e|ir|as)|publi(?:ca|car|que|ques|quen)|pon(?:er|gas?)?|cuelg(?:a|ues)|colgar|mont(?:a|ar|es)|compart(?:e|ir|as)|post(?:ea|ear|ees)?|coloc(?:a|ar)|anad(?:e|ir)|agreg(?:a|ar)|upload|share|put)(?:me)?(?:l[oa]s?)?\b|\bme (?:subes|pones|publicas|cuelgas)\b`;
const SEND_THERE = String.raw`(?:${POST}|\b(?:actualiza|actualizar|cambia|cambiar|manda|mandar|envia|enviar|update)(?:me)?(?:l[oa]s?)?\b)`;
const SAME_SENTENCE = String.raw`(?:[^.]|\.(?=\d))`;
/** "escribe en mi estado que…" puts it there. "escríbeme un estado" does not. */
const WRITE_IN = String.raw`\bescrib(?:e|ir|as)\b${SAME_SENTENCE}{0,200}? ?\ben (?:mis?|el|los) (?:estados?|status)\b${ELSE_STATUS}`;
const TO_STATUS = new RegExp(String.raw`(?:${SEND_THERE})${SAME_SENTENCE}{0,300}?${MY_STATUS}|${MY_STATUS}${SAME_SENTENCE}{0,60}?(?:${POST})|(?:${POST}) estado\b${ELSE_STATUS}(?! del?\b(?! ${WHATSAPP}))|${WRITE_IN}`);
/** Asked to have one written: nothing says yet that it goes out. */
const WRITE_ONE = new RegExp(String.raw`\b(?:haz|hacer|hagas|crea|crear|escrib[eai]\w*|redact\w+|prepar\w+|dise[nñ]\w+|make|write)(?:me)?\b${SAME_SENTENCE}{0,60}?${MY_STATUS}`);
/** "no lo subas a mi estado", "publícalo en el grupo, no en mi estado", "… y no lo subas". "Sin preguntarme" is not one of these. */
const NO = String.raw`\b(?:no|sin|nunca|don t|not|without)\b(?! (?:me |yo |tu |que |lo )*(?:pregunt|pid|ped|esper|consult|aprob|confirm|avis))(?: \w+){0,2} (?:${SEND_THERE})`;
const NOT_STATUS = [new RegExp(String.raw`${NO}${SAME_SENTENCE}{0,60}?${MY_STATUS}|\b(?:no|ni|menos) (?:a|en|al)\b(?: \w+)? estados?\b`, 'g'), new RegExp(NO, 'g')];
/** Whether they ordered to post something in their status: «sube a mi estado…», «en mi estado pon…». */
const without = (order: string) => NOT_STATUS.reduce((t, not) => t.replace(not, ' '), about(order));
export const ordersStatus = (order: string) => TO_STATUS.test(without(order));
/** … or at least to have it ready: «hazme un estado de la lavadora». That one waits for their yes. */
export const wantsStatus = (order: string) => ordersStatus(order) || WRITE_ONE.test(about(order));
const SOME_STATUS = new RegExp(String.raw`(?<!\b(?:buen|mal|perfecto|excelente|mejor|peor|gran|que|cual|he|has|ha|han|hemos|habia|haber) )\b(?:estados?|status)\b${ELSE_STATUS}(?! del?\b(?! (?:mi |el )?${WHATSAPP}))`);
const TAKE_AWAY = new RegExp(String.raw`\b(?:borr|elimin|quit|delet|remov)\w*${SAME_SENTENCE}{0,40}?\b(?:estados?|status)\b`, 'g');
/** They speak of their status in some way that is not a clear order. Enough to show them the text and ask, never to post it. */
export const speaksOfStatus = (order: string) => wantsStatus(order) || SOME_STATUS.test(without(order).replace(TAKE_AWAY, ' '));
/** Something about their chats, and not only that WhatsApp has to be opened to do another thing there. */
export const speaksOfChats = (order: string) =>
  /\b(?:chats?|mensaj\w*|convers\w*|escrit[oa]s?|escribio|escribieron|escriben|contest\w*|respond\w*|respuest\w*|quien\w*|le(?:e|er|eme|elos|ido|idos)|pendientes?|nuev[oa]s|dij\w*|dice\w*|busc\w*|resum\w*|messages?|who|unread|said)\b/.test(bare(order));
const wordsIn = (s: string) => bare(s).split(/[^\p{L}\p{N}]+/u);
/** Their channel in Telegram, also said only "mi canal". Not a channel of WhatsApp. */
const TELEGRAM = /\btele?gra[mn]\w*|\btelgram\b|\b(?:mis?|al|el|en|los) canal(?:es)?\b(?! de (?:mi )?(?:wh?a|tv|tele\b|youtube))/;
export const mentionsTelegram = (order: string) => TELEGRAM.test(bare(order));
/** Ordered to publish there. For a channel people also say "manda al canal que…". */
export const ordersTelegram = (order: string) => askedFor(order) === 'publish' || (mentionsTelegram(order) && ordersMessage(order));
/** The same thing told in several places. Without the ñ it is also a bell: only what is done to a campaign counts. */
export const speaksOfCampaign = (order: string) =>
  /campa(?:ñ|n\u0303|ni|ny)a|campaign/i.test(order) || /\b(?:ha(?:z|cer|ga|zme)|lanz\w+|crea\w*|prepar\w+|arm\w+|mont\w+|mi|otra|nueva) (?:una |la |mi |otra )?campana\b(?! de (?:cocina|extracci|humo))/.test(plain(order));

/** Ordered to make one, and not only spoken of: "dame ideas para una campaña" is something else. */
export const ordersCampaign = (order: string) =>
  speaksOfCampaign(order) && /\b(?:ha(?:z|cer|ga|cerme|zme)|has|as|lanz\w+|crea\w*|prepar\w+|arm\w+|mont\w+|public\w+|quiero|necesito|organi[zc]\w+|make|create|launch|run|start) (?:me |nos )?(?:una |la |mi |otra |esta |an? |the |my )?(?:nueva |new |gran )?(?:campa(?:n|ni|ny)a|campaign)/.test(plain(order).replace(/\s+/g, ' '));

/** Their status and no other place: nothing of Facebook is named, nor `place`. It must not end up published there. */
export const onlyStatus = (order: string, place = '') =>
  wantsStatus(order) && !/\b(face\w*|fb|perfil|muro|biografia|grupos?|paginas?|profile|wall|groups?|pages?)\b/.test(bare(order)) && !mentionsTelegram(order) && !wordsIn(place).some((w) => w.length > 3 && wordsIn(order).includes(w));

const LOOK = String.raw`\b(?:revis|le[ea]|mir|ver\b|abr[ei]|entra|cheq|busc|resum|hay\b|tengo|quien|que\b|dime|dijo|check|read|open|any)\w*`;
const LOOKS = new RegExp(String.raw`${LOOK}(?:(?!escrib[ae]|contact|interesad|public)[^.]){0,70}?${WHATSAPP}|${WHATSAPP}(?:(?!escrib[ae]|contact|interesad|public)[^.]){0,40}?${LOOK}`);
/** Asked to look there: «¿tengo WhatsApps nuevos?», «revisa mi wasap». */
export const asksForWhatsapp = (order: string) => LOOKS.test(bare(order).replace(/\b(?:escrib|contact|llam)\w*(?:me|nos)\b/g, ' contact '));

const ELSEWHERE = /\b(?:mess?enger|facebook|face|correo|e ?mail|gmail|sms|telegram|instagram|comentari\w*)\b/;
/** To write to somebody without saying where means WhatsApp, which is the only place where Juanita writes to people. */
export const meansWhatsapp = (order: string) => mentionsWhatsapp(order) || wantsStatus(order) || (ordersMessage(order) && !ELSEWHERE.test(bare(order)));

/** They ordered to read what is unread, although the others will see it. Looking whether there is something new is not that. */
export const opensUnread = (order: string) =>
  /\b(?:le(?:e|er|eme|erme|elos|eras)|abr[ei]\w*|resum\w+|contesta\w*|respond[ea]\w*|read|open)\b[^.]{0,50}(?:sin leer|no leid|pendientes?\b|sin contestar|sin responder|unread)/.test(bare(order));
