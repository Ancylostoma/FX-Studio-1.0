/** Small pieces for the panel. Texts are always written as text, never as HTML: they come from web pages and from a model. */
export const $ = (id) => document.getElementById(id);

export function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'role' && k !== 'list') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...children.flat(Infinity).filter((c) => c instanceof Node || (typeof c === 'string' && c)));
  return e;
}
export const p = (text, className) => el('p', { text, className });
export const row = (...children) => el('div', { className: 'row' }, ...children);

/** A button that waits for its work, cannot be pressed twice meanwhile, and says next to it if something fails. */
export function button(text, work, className = '') {
  return el('button', {
    type: 'button',
    text,
    className,
    onclick: async (e) => {
      const b = e.currentTarget;
      const card = b.closest('.card, section, main') ?? document.body;
      card.querySelector(':scope > .problem')?.remove();
      b.disabled = true;
      try {
        await work(b);
      } catch (err) {
        card.append(el('p', { className: 'problem bad small', role: 'alert', text: err.message }));
      }
      b.disabled = false;
    },
  });
}

/** Only web addresses become links. */
export const link = (url, text) => (/^https?:\/\//i.test(url ?? '') ? el('a', { href: url, target: '_blank', rel: 'noreferrer', text }) : el('span', { text }));

export function field(label, input) {
  input.addEventListener('input', () => (input.closest('.card') ?? input).setAttribute('data-dirty', ''));
  return el('label', { className: 'field' }, el('span', { text: label }), input);
}

/**
 * Puts one card for each thing, touching only the ones that changed: what the person is writing in the
 * others stays. A card where they are writing is only replaced if it is now about something else.
 */
export function cards(box, items, build, empty) {
  const old = new Map([...box.children].filter((n) => n.dataset.key).map((n) => [n.dataset.key, n]));
  const next = items.map((item) => {
    const seen = JSON.stringify(item);
    const known = old.get(item.id);
    if (known && (known.seen === seen || (known.hasAttribute('data-dirty') && known.dataset.state === String(item.state ?? item.status)))) return known;
    const node = build(item);
    node.dataset.key = item.id;
    node.dataset.state = String(item.state ?? item.status);
    node.seen = seen;
    return node;
  });
  if (!next.length && empty) next.push(p(empty, 'small'));
  if (next.length !== box.childNodes.length || next.some((n, i) => n !== box.childNodes[i])) box.replaceChildren(...next);
}

export const when = (iso) => (iso ? new Date(iso).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' }) : '');
export const money = (usd) => `${usd < 0.01 && usd > 0 ? usd.toFixed(4) : usd.toFixed(2)} USD`;
