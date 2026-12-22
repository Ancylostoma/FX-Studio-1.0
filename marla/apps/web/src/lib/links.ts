/** Bare https links in plain text. The visible text is always the real address, so a link cannot pose as another site. */
const URL_RE = /https:\/\/[^\s"'<>\\)\]}]+/g;

export function splitLinks(text: string): Array<{ text: string; href?: string }> {
  const out: Array<{ text: string; href?: string }> = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const url = m[0].replace(/[.,;:!?]+$/, '');
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: url, href: url });
    last = m.index + url.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** Links the server extracted from the result of an approved action. */
export function resultLinks(result: unknown): string[] {
  const links = (result as { links?: unknown } | null)?.links;
  return Array.isArray(links) ? links.filter((u): u is string => typeof u === 'string' && u.startsWith('https://')) : [];
}
