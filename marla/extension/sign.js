/**
 * The sign at the top of the tab where Juanita works: "Juanita está trabajando" and what she is doing now, with
 * a button to stop her. The worker puts it only in the tabs that she uses, and takes it away when she ends.
 *
 * It is drawn apart from the page: the page cannot read it nor press its button, and Juanita does not take it
 * for something that the page says. It lets clicks through, so it does not get in the way of what is under it.
 */
globalThis.juanitaSign ??= (() => {
  const HEAD = { working: 'Juanita está trabajando', waits: 'Juanita te necesita', over: 'Juanita' };
  const COLOR = { working: '#6d28d9', waits: '#92400e', over: '#065f46' };
  const NAMED = /^Juanita: .*? — /;
  const host = document.createElement('juanita-sign');
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    :host { all: initial; }
    div { position: fixed; inset: 0 0 auto 0; z-index: 2147483647; box-sizing: border-box; min-height: 34px; padding: 4px 12px; display: flex; align-items: center; justify-content: center; gap: 10px;
      color: #fff; font: 14px/1.35 system-ui, sans-serif; box-shadow: 0 1px 8px #0006; pointer-events: none; }
    i { flex: none; width: 9px; height: 9px; border-radius: 50%; background: #fff; }
    .working i { animation: beat 1.2s ease-in-out infinite; }
    p { margin: 0; min-width: 0; max-height: 2.7em; overflow: hidden; }
    button { flex: none; pointer-events: auto; cursor: pointer; font: inherit; font-weight: 600; padding: 2px 12px; border: 1px solid #fff; border-radius: 7px; background: #fff; color: #111; }
    button:focus-visible { outline: 3px solid #fde047; }
    [hidden] { display: none; }
    @keyframes beat { 50% { opacity: .25; } }
    @media (prefers-reduced-motion: reduce) { .working i { animation: none; } }
  </style><div><i></i><p role="status"><strong></strong> <span></span></p><button type="button">Parar</button></div>`;
  const [bar, head, words, stop] = ['div', 'strong', 'span', 'button'].map((s) => root.querySelector(s));
  let now = null;
  let timer = null;
  let going = null;

  /** Pages draw themselves again and change their title: it is put back while Juanita is at it. */
  function keep() {
    if (!now || !document.documentElement) return;
    if (!host.isConnected) document.documentElement.append(host);
    const title = `Juanita: ${now.words.replace(/\s+/g, ' ').replaceAll(' — ', ', ').trim()} — `;
    if (document.title && !document.title.startsWith(title)) document.title = title + document.title.replace(NAMED, '');
  }
  function away() {
    now = null;
    clearInterval(timer);
    timer = null;
    host.remove();
    if (NAMED.test(document.title)) document.title = document.title.replace(NAMED, '');
  }

  /** `state`: working, waits (for the person) or over. */
  function show(next) {
    clearTimeout(going);
    now = next;
    bar.className = next.state;
    bar.style.background = COLOR[next.state];
    head.textContent = HEAD[next.state] + (next.state === 'over' ? ':' : ' ·');
    words.textContent = next.words;
    stop.hidden = next.state === 'over' || !next.canStop;
    stop.disabled = false;
    keep();
    timer ??= setInterval(keep, 1500);
    if (next.state === 'over') going = setTimeout(away, 12_000);
  }

  // Her window was covered and it is seen again: she goes on now.
  document.addEventListener('visibilitychange', () => {
    if (now && now.state !== 'over' && document.visibilityState === 'visible') void chrome.runtime.sendMessage({ type: 'sign:seen' }).catch(() => undefined);
  });
  stop.addEventListener('click', async (e) => {
    if (!e.isTrusted) return;
    stop.disabled = true;
    globalThis.juanitaStopped = true; // what is reading this page stops now
    const r = await chrome.runtime.sendMessage({ type: 'sign:stop' }).catch(() => null);
    globalThis.juanitaStopped = Boolean(r?.ok);
    show(r?.ok ? { state: 'over', words: 'Lo paraste. No sigo.' } : { state: 'waits', words: 'No pude avisar a Juanita. Usa «Parar todo» en el panel.', canStop: true });
  });
  return show;
})();
