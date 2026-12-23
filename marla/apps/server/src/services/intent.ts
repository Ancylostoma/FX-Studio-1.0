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
