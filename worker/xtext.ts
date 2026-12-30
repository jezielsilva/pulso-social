// Regras de texto do X, usadas pelo Worker e pelo editor (sem dependências).

export const X_LIMIT = 280;

const TLD = 'com|net|org|br|app|dev|io|co|me|shop|store|site|online|link|info|ly|gl|ee|tv|gg';
const URL_RE = new RegExp(`https?:\\/\\/[^\\s]+|(?<![@\\w.-])(?:[a-z0-9-]+\\.)+(?:${TLD})(?![\\w.-]*\\w)(?:\\/[^\\s]*)?`, 'gi');
const EMOJI_RE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u;

/** O X transforma domínios em link mesmo sem https:// (e cobra mais caro por eles na API). */
export const hasLink = (text: string) => text.search(URL_RE) >= 0;

/** Tamanho do post na conta do X: link vale 23, emoji vale 2, letras comuns valem 1. */
export function xLength(text: string) {
  let n = 0;
  const rest = text.normalize('NFC').replace(URL_RE, () => { n += 23; return ''; });
  for (const { segment } of new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }).segment(rest)) {
    if (EMOJI_RE.test(segment)) { n += 2; continue; }
    for (const ch of segment) {
      const c = ch.codePointAt(0)!;
      n += c <= 4351 || (c >= 8192 && c <= 8205) || (c >= 8208 && c <= 8223) || (c >= 8242 && c <= 8247) ? 1 : 2;
    }
  }
  return n;
}
