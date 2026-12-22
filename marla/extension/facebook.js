/**
 * Runs on Facebook, with the person's own session. It does nothing until they press a button in
 * Juanita's panel. Then it can do two things: read the text that is on the screen at that moment, or
 * write a text in the box that they opened.
 *
 * It never scrolls, opens pages, clicks or presses keys, and it never reads passwords, cookies or private
 * chats. Publishing, commenting and saving are Facebook's own buttons, and the person presses them.
 */
const POST_MAX = 3000;
const POSTS_MAX = 20;
const EDITABLE = '[contenteditable="true"], textarea';
/** Lines with nothing but names of buttons, how long ago it was, or loose letters. */
const NOISE = /^((me gusta|comentar|compartir|responder|enviar|seguir|like|comment|share|reply|send|follow|·|\d+ ?(min|h|d|sem)|\S)(\s+|$))+$/iu;

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Facebook may draw emojis and line breaks its own way: only letters and numbers are compared. */
const same = (s) => s.replace(/[^\p{L}\p{N}]+/gu, '') || s.trim();
const onScreen = (el) => [...el.getClientRects()].some((r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight);
/** Private chats, in their own page or in the small windows over any other. */
const isChat = (el) => location.pathname.startsWith('/messages') || /messenger|mensaje|message/i.test(labelOf(el));
const labelOf = (el) => el.getAttribute('aria-label') || el.getAttribute('aria-placeholder') || el.getAttribute('placeholder') || '';
const textOf = (el) => el.value ?? el.innerText;

let last = null;
document.addEventListener('focusin', (e) => (last = e.target.closest?.(EDITABLE) ?? last), true);

const openDialog = () => [...document.querySelectorAll('[role="dialog"]')].filter(onScreen).at(-1);

/** The box to write in: the one the person clicked, or the one of the window that is open. Never a guess. */
function findBox() {
  const dialog = openDialog();
  if (last?.isConnected && onScreen(last) && (!dialog || dialog.contains(last))) return last;
  const inside = dialog ? [...dialog.querySelectorAll(EDITABLE)].filter(onScreen) : [];
  return inside.length === 1 ? inside[0] : null;
}

/** Text as a person reads it, without the names of the buttons or the loose letters Facebook hides in it. */
const clean = (text) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !NOISE.test(l))
    .join('\n')
    .slice(0, POST_MAX);

function readPosts(box) {
  if (location.pathname.startsWith('/messages')) return [];
  // A post opened in its own window covers the rest. The window for writing a new one does not count.
  const dialog = openDialog();
  const post = dialog?.querySelector('[role="article"]') ? dialog : null;
  // Private chats float outside of the main part.
  const root = post ?? document.querySelector('[role="main"]');
  if (!root) return [];
  const all = [...root.querySelectorAll('[role="feed"] > *, [aria-posinset], [role="article"]')];
  const outer = all.filter((el) => !all.some((other) => other !== el && other.contains(el)));
  const blocks = outer.length && !post ? outer : [root];
  const texts = blocks.filter((el) => onScreen(el) && !(box && el === box)).map((el) => clean(el.innerText));
  return [...new Set(texts)].filter((t) => t.length > 15).slice(0, POSTS_MAX);
}

function read() {
  const box = findBox();
  const usable = box && !isChat(box) ? box : null;
  const picked = document.getSelection();
  const selection = picked && !usable?.contains(picked.anchorNode) ? picked.toString().trim() : '';
  return {
    title: document.title.replace(/^\(\d+\+?\)\s*/, '').replace(/\s*\|\s*Facebook$/, ''),
    selection,
    posts: selection ? [] : readPosts(usable),
    box: usable ? { label: labelOf(usable), text: textOf(usable).trim() } : null,
  };
}

/** Replaces what is in the box, in the way that Facebook's editor accepts: as if the person pasted it. */
async function write(text) {
  const box = findBox();
  if (!box) return { ok: false, reason: 'no_box' };
  const where = labelOf(box);
  box.focus({ preventScroll: true });
  if (box.tagName === 'TEXTAREA') {
    box.select();
    document.execCommand('insertText', false, text);
  } else {
    const selectAll = async () => {
      document.getSelection().selectAllChildren(box);
      await wait(60); // the editor learns about the selection a moment later
    };
    await selectAll();
    const data = new DataTransfer();
    data.setData('text/plain', text);
    const ignored = box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    await wait(150);
    if (ignored && same(textOf(box)) !== same(text)) {
      await selectAll();
      document.execCommand('insertText', false, text);
      await wait(150);
    }
  }
  return same(textOf(box)) === same(text) ? { ok: true, where } : { ok: false, reason: 'not_written' };
}

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  if (msg?.type === 'read') respond(read());
  if (msg?.type === 'write') {
    write(String(msg.text)).then(respond);
    return true; // the answer comes later
  }
});
