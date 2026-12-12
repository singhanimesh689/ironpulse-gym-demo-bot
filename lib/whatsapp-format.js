// Markdown -> WhatsApp formatting, and splitting long replies under WhatsApp's 4096-char text limit.
// Pure functions, no dependencies (unit-tested in tests/run-whatsapp-tests.js).

const B = '\u0001'; // placeholder for WhatsApp bold markers, so the italic pass can't touch them

/** Convert the model's markdown to WhatsApp formatting (*bold*, _italic_, ~strike~, "- " bullets). */
function formatWhatsApp(text) {
  let s = String(text || '').replace(/\r\n?/g, '\n');

  // [text](url) -> text (url)
  s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1 ($2)');

  // Tables: drop separator rows, turn "| a | b |" into "a - b".
  s = s.split('\n').map((line) => {
    const t = line.trim();
    if (/^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/.test(t)) return null;
    if (t.startsWith('|') && t.endsWith('|') && t.length > 1) return t.slice(1, -1).split('|').map((c) => c.trim()).filter(Boolean).join(' - ');
    return line;
  }).filter((l) => l !== null).join('\n');

  // Headings -> bold line (inner bold markers removed first).
  s = s.replace(/^[ \t]*#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/gm, (_, title) => `${B}${title.replace(/\*\*|__/g, '')}${B}`);

  // "* item" / "• item" / "+ item" bullets -> "- item" (before italics, so "* " is not read as emphasis).
  s = s.replace(/^([ \t]*)[*•+][ \t]+/gm, '$1- ');

  // **bold** / __bold__ -> placeholder bold.
  s = s.replace(/\*\*(?=\S)([^\n]*?\S)\*\*/g, `${B}$1${B}`);
  s = s.replace(/__(?=\S)([^\n]*?\S)__/g, `${B}$1${B}`);

  // *italic* (single asterisks left over) -> _italic_.
  s = s.replace(/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?![*\w])/g, '$1_$2_');

  // ~~strike~~ -> ~strike~
  s = s.replace(/~~(?=\S)([^\n]*?\S)~~/g, '~$1~');

  s = s.split(B).join('*');
  return s.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Split text into chunks of at most `max` chars: prefer paragraph breaks, then line breaks,
 * then sentence ends, then spaces; hard cut only when a single "word" is longer than the window.
 */
function splitMessage(text, max = 3500) {
  const chunks = [];
  let rest = String(text || '').trim();
  const minCut = Math.floor(max * 0.3); // avoid tiny chunks when a boundary sits very early
  while (rest.length > max) {
    const win = rest.slice(0, max + 1); // +1: a boundary exactly at max still counts
    let cut = -1;
    for (const find of [
      () => win.lastIndexOf('\n\n'),
      () => win.lastIndexOf('\n'),
      () => { let i = -1; for (const m of win.matchAll(/[.!?।](?=\s)/g)) i = m.index + 1; return i; },
      () => win.lastIndexOf(' '),
    ]) {
      const i = find();
      if (i >= minCut && i <= max) { cut = i; break; }
    }
    if (cut < 0) {
      cut = max;
      const code = rest.charCodeAt(cut - 1);
      if (code >= 0xd800 && code <= 0xdbff) cut--; // never split a surrogate pair (emoji)
    }
    chunks.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

module.exports = { formatWhatsApp, splitMessage };
