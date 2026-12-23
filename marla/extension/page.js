/**
 * Juanita's eyes and hands in a page of a site that the person authorized. The worker puts it there when a
 * mission needs it; it is not in any other page and does nothing by itself.
 *
 * It finds things by what they are called, as a person would, never by their position. It does not see or
 * fill passwords, cards or codes, and it stops at checks for humans. Before pressing a button it makes sure
 * that the page says exactly what the person approved.
 */
globalThis.juanita ??= (() => {
  const TEXT_MAX = 9000;
  const ELEMENTS_MAX = 160;
  const refs = new Map();
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const tidy = (s, max = 160) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const plain = (s) => tidy(s, 1e5).toLowerCase();

  const seen = (el) => el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) !== false && [...el.getClientRects()].some((r) => r.width > 1 && r.height > 1);
  const byId = (el, ids) => (ids ?? '').split(/\s+/).filter(Boolean).map((id) => el.getRootNode().getElementById?.(id)?.textContent).join(' ');
  const isButton = (el) => el.matches('button, [role="button"], input[type="submit"], input[type="button"], input[type="image"], input[type="reset"], summary');

  /** What a person would call it. */
  function nameOf(el) {
    const inside = isButton(el) || el.tagName === 'A' ? el.innerText || el.querySelector('img[alt]')?.alt : '';
    const own = [el.getAttribute('aria-label'), byId(el, el.getAttribute('aria-labelledby')), isButton(el) && el.tagName === 'INPUT' && (el.value || el.alt || 'Enviar'), inside, [...(el.labels ?? [])].map((l) => l.innerText).join(' '), el.placeholder, el.title, el.name, el.id];
    return tidy(own.find((n) => n && tidy(n)));
  }

  /** Every element of the page, also those inside open components. */
  function* all(root = document) {
    for (const el of root.querySelectorAll('*')) {
      yield el;
      if (el.shadowRoot) yield* all(el.shadowRoot);
    }
  }

  /** Passwords, cards and codes that arrive by message: Juanita neither reads nor writes them. */
  const isPrivate = (el) =>
    ['password', 'file', 'hidden'].includes(el.type) || /cc-|one-time-code|password/.test(el.autocomplete ?? '') || /tarjeta|card.?number|\bcvv?\b|\bcvc\b|\bpin\b|c[oó]digo de (verificaci|seguridad)|contrase|password|verification code/i.test(`${el.name} ${el.id} ${nameOf(el)}`);
  const isCard = (el) => /cc-(number|csc|exp)/.test(el.autocomplete ?? '') || /n[uú]mero de (la )?tarjeta|card.?number|\bcvv?\b|\bcvc\b/i.test(`${el.name} ${el.id} ${nameOf(el)}`);

  function roleOf(el) {
    if (el.matches('select')) return 'choice';
    if (el.matches('input[type="checkbox"], input[type="radio"], [role="checkbox"], [role="radio"], [role="switch"]')) return 'check';
    if (isButton(el)) return 'button';
    if (el.matches('textarea, input, [contenteditable=""], [contenteditable="true"], [role="textbox"]')) return 'box';
    if (el.matches('a[href]') && /^https?:/.test(el.href)) return 'link';
    return null;
  }
  const checked = (el) => el.checked ?? el.getAttribute('aria-checked') === 'true';
  const valueOf = (el) => {
    const role = roleOf(el);
    if (role === 'choice') return tidy(el.selectedOptions[0]?.textContent, 500);
    if (role === 'check') return checked(el) ? 'sí' : 'no';
    return tidy(el.isContentEditable ? el.innerText : el.value, 500);
  };

  /** Which form it belongs to: what pressing a button may send. */
  function formOf(el, forms) {
    const form = el.form ?? el.closest('form, [role="form"], [role="dialog"], dialog');
    if (!form) return undefined;
    if (!forms.has(form)) forms.set(form, `f${forms.size + 1}`);
    return forms.get(form);
  }

  /** Something that Juanita must not go through alone. */
  function barrier(text, elements) {
    const status = performance.getEntriesByType('navigation')[0]?.responseStatus ?? 0;
    const short = text.length < 1500;
    const challenge = /just a moment|checking your browser|verif(y|ica|ique) (that )?(you are|que eres|que es) (a )?human|unusual traffic|tr[aá]fico inusual|no soy un robot|i.?m not a robot|security check|comprobaci[oó]n de seguridad/i;
    if ((short && challenge.test(`${document.title} ${text}`)) || (short && captcha())) return ['captcha', ''];
    if (elements.some((el) => seen(el) && isCard(el))) return ['payment', ''];
    if (elements.some((el) => el.type === 'password' && seen(el) && isSignInPage(el, text, elements))) return ['login', ''];
    if ([401, 403, 429, 451].includes(status)) return ['blocked', `la web respondió ${status}`];
    if (status >= 400) return ['error', `la web respondió ${status}`];
    return [null, null];
  }
  /** A page for signing in, and not a page with a small sign-in form at the top. */
  function isSignInPage(password, text, elements) {
    const form = password.form;
    if (!form) return text.length < 2500;
    const others = elements.some((el) => !form.contains(el) && ['text', 'email', 'tel'].includes(el.type) && seen(el));
    return !others && text.length - form.innerText.length < 800;
  }
  const captcha = () => [...all()].some((el) => el.tagName === 'IFRAME' && /recaptcha\/(api2|enterprise)\/(anchor|bframe)(?!.*size=invisible)|hcaptcha\.com|challenges\.cloudflare\.com|arkoselabs|geetest/.test(el.src) && seen(el));

  /** Waits until the page stops changing, up to five seconds. */
  async function settled() {
    let last = Date.now();
    const start = last;
    const o = new MutationObserver(() => (last = Date.now()));
    o.observe(document, { childList: true, subtree: true, characterData: true });
    while (Date.now() - last < 600 && Date.now() - start < 5000) await wait(150);
    o.disconnect();
  }

  function readText() {
    const main = document.querySelector('main, [role="main"]');
    const body = document.body?.innerText ?? '';
    const chosen = main && main.innerText.trim().length > 400 ? main.innerText : body;
    // Notices such as "message sent" are often outside of the main part.
    const notices = [...document.querySelectorAll('[role="alert"], [role="status"], [role="dialog"], dialog[open]')].filter(seen).map((e) => e.innerText);
    return [...notices.filter((n) => !chosen.includes(n)), chosen].join('\n').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  }

  /** What the page says and what can be done in it, with a short name for each thing. */
  async function look() {
    await settled();
    refs.clear();
    const everything = [...all()];
    const text = readText();
    const [stop, detail] = barrier(text, everything.filter((el) => el.tagName === 'INPUT'));
    const page = { url: location.href, title: tidy(document.title.replace(/^Juanita: .*? — /, ''), 300), barrier: stop, detail, text: text.slice(0, TEXT_MAX), elements: [] };
    if (stop && stop !== 'error') return { ...page, text: '' };
    const forms = new Map();
    const main = document.querySelector('main, [role="main"]');
    const known = new Set();
    const items = [];
    for (const el of everything) {
      const role = roleOf(el);
      if (!role || !seen(el) || el.disabled || el.readOnly || (role !== 'link' && role !== 'button' && isPrivate(el))) continue;
      const name = nameOf(el);
      if (role === 'link') {
        const key = `${name}|${el.href}`;
        if (!name || known.has(key)) continue;
        known.add(key);
      }
      // A component inside of another one says the same twice.
      if (role === 'box' && el.parentElement?.closest('[contenteditable="true"], [role="textbox"]')) continue;
      items.push({ el, role, name, first: role !== 'link' ? 2 : main?.contains(el) ? 1 : 0 });
    }
    // If they do not all fit, the boxes and buttons stay, then the links of the main part.
    const kept = new Set([...items].sort((a, b) => b.first - a.first).slice(0, ELEMENTS_MAX));
    for (const i of items) {
      if (!kept.has(i)) continue;
      const ref = `e${refs.size + 1}`;
      refs.set(ref, i.el);
      const e = { ref, role: i.role, name: i.name };
      if (i.role === 'link') e.href = i.el.href.slice(0, 1000);
      else {
        const form = formOf(i.el, forms);
        if (form) e.form = form;
        if (i.role !== 'button') e.value = valueOf(i.el);
        if (i.role === 'choice') e.options = [...i.el.options].map((o) => tidy(o.textContent, 80)).filter(Boolean).slice(0, 30);
      }
      page.elements.push(e);
    }
    return page;
  }

  /** The element that had that name when the person or Juanita saw it, if the page is still the same one. */
  function find(ref, name, page) {
    const el = refs.get(ref);
    if (!el || page !== location.href) return { problem: 'stale', detail: 'La página ya no es la misma' };
    if (!el.isConnected || !seen(el) || el.disabled) return { problem: 'changed', detail: `Ya no está «${name}»` };
    if (nameOf(el) !== name) return { problem: 'changed', detail: `Donde ponía «${name}» ahora pone «${nameOf(el)}»` };
    return { el };
  }

  /** Writes the way pages built with React and similar notice, and returns what was left in the box. */
  async function put(el, value) {
    const role = roleOf(el);
    if (role === 'check') {
      if (checked(el) !== /^(s[ií]|true|1|yes|x)$/i.test(value.trim())) el.click();
    } else if (role === 'choice') {
      const option = [...el.options].find((o) => plain(o.textContent) === plain(value)) ?? [...el.options].find((o) => plain(o.value) === plain(value));
      if (option) setValue(el, option.value);
    } else if (el.isContentEditable) {
      el.focus({ preventScroll: true });
      document.getSelection().selectAllChildren(el);
      document.execCommand('insertText', false, value);
    } else setValue(el, value);
    await wait(200);
    return valueOf(el);
  }
  function setValue(el, value) {
    el.focus({ preventScroll: true });
    const proto = { TEXTAREA: HTMLTextAreaElement, SELECT: HTMLSelectElement }[el.tagName] ?? HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.blur();
  }

  async function fill({ ref, name, value, page }) {
    const f = find(ref, name, page);
    if (!f.el) return { ok: false, ...f };
    if (isPrivate(f.el)) return { ok: false, problem: 'refused', detail: 'Ahí van datos privados que no escribo' };
    const left = await put(f.el, value);
    return { ok: true, value: left.slice(0, 500) === tidy(value, 500) ? value : left, page: await look() };
  }

  /** Checks that everything is as approved and, only then, presses. It answers before the page can go away. */
  async function press({ ref, button, page, form }) {
    const f = find(ref, button, page);
    if (!f.el) return { ok: false, ...f };
    if (captcha()) return { ok: false, problem: 'refused', detail: 'El formulario tiene una comprobación para humanos', page: { ...(await look()), barrier: 'captcha', text: '', elements: [] } };
    for (const field of form) {
      const x = find(field.ref, refs.get(field.ref) ? nameOf(refs.get(field.ref)) : field.name, page);
      if (!x.el) return { ok: false, ...x };
      if (isPrivate(x.el)) return { ok: false, problem: 'refused', detail: 'El formulario tiene datos privados' };
      if (field.edited) await put(x.el, field.value);
      if (plain(valueOf(x.el)) !== plain(tidy(field.value, 500))) return { ok: false, problem: 'changed', detail: `En «${field.name}» ya no pone lo que aprobaste` };
    }
    // Nor can there be anything that the person did not see in the approval.
    const forms = new Map();
    const mine = formOf(f.el, forms);
    const approved = new Set(form.map((x) => refs.get(x.ref)));
    for (const [, el] of refs) {
      if (['link', 'button', null].includes(roleOf(el)) || approved.has(el) || !el.isConnected || formOf(el, forms) !== mine) continue;
      if (valueOf(el)) return { ok: false, problem: 'changed', detail: `«${nameOf(el)}» tiene algo que no estaba cuando lo aprobaste` };
    }
    const again = find(ref, button, page);
    if (!again.el) return { ok: false, ...again };
    setTimeout(() => again.el.click(), 30);
    return { ok: true };
  }

  return { look, fill, press };
})();
