import { Fragment, type ReactNode } from 'react';
import { keywordParts } from '../../domain/relics/relicKeywords';
import { shownText } from '../../domain/gameText';

/** A number in effect text ("+12%", "2", "0.2"); not one glued to a word ("Lv2", "5th"). */
const NUMBER_RE = /(?<![\w.])([+-]?\d+(?:\.\d+)?%?)(?![\w])/g;

/** Plain text with its numbers set in <b class="num">, so a relic's amounts stand out. */
function withNumbers(text: string) {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(NUMBER_RE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    out.push(<b key={at} className="num">{m[1]}</b>);
    last = at + m[0].length;
  }
  if (!out.length) return text;
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/**
 * Relic text with its keywords explained (5.0.129, the owner: "explain unique relic effects"): each keyword the game describes (Punishment,
 * Exhaust, Vulnerable...) gets a dotted underline and shows the game's own description with its numbers on hover. Same on the Relics
 * cards and list, the compare panel and the suggested relics. Numbers in the plain parts are bold in the accent colour
 * (2026-12-12); `numbers={false}` turns that off (card text of characters).
 */
export function KeywordText({ text, keywords, skip, numbers = true }: { text: string; keywords?: readonly string[]; skip?: readonly string[]; numbers?: boolean }) {
  const parts = keywordParts(text, keywords, skip);
  return (
    <>
      {parts.map((p, i) =>
        p.info ? (
          <span key={i} className="kw" title={`${p.info.name}: ${shownText(p.info)}`} data-testid="relic-keyword">
            {p.text}
          </span>
        ) : (
          <Fragment key={i}>{numbers ? withNumbers(p.text) : p.text}</Fragment>
        ),
      )}
    </>
  );
}
