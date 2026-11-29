export type ExtractedNames = readonly string[];

const nonNameCapitalizedWords: readonly string[] = Object.freeze([
  'a', 'after', 'an', 'and', 'at', 'before', 'during', 'every', 'for', 'from', 'he', 'i', 'in', 'it', 'last',
  'my', 'next', 'on', 'our', 'she', 'that', 'the', 'their', 'this', 'today', 'tomorrow', 'we', 'yesterday', 'you',
]);

/**
 * Heuristic extraction of title-cased name candidates. This is not named-entity recognition;
 * sentence-initial capitalized words may be ambiguous and the result is only a candidate list.
 */
export function extractNames(text: string): ExtractedNames {
  if (typeof text !== 'string') throw new TypeError('Text for name extraction must be a string.');
  const pattern = /\p{Lu}[\p{Ll}]+(?:[-'][\p{Lu}]?[\p{Ll}]+)*/gu;
  const matches = [...text.matchAll(pattern)];
  const candidates: string[] = [];

  for (let index = 0; index < matches.length;) {
    const first = matches[index];
    if (!first || first.index === undefined) { index += 1; continue; }
    const words = [first[0]];
    let end = first.index + first[0].length;
    let next = index + 1;
    while (next < matches.length) {
      const match = matches[next];
      if (!match || match.index === undefined || !/^\s+$/u.test(text.slice(end, match.index))) break;
      words.push(match[0]);
      end = match.index + match[0].length;
      next += 1;
    }
    if (!nonNameCapitalizedWords.includes(words[0]!.toLocaleLowerCase('en-US'))) candidates.push(words.join(' '));
    index = Math.max(index + 1, next);
  }

  const seen = new Set<string>();
  const unique = candidates.filter((name) => {
    const key = name.toLocaleLowerCase('en-US');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return Object.freeze(unique);
}
