export interface NormalizationOutput {
  readonly originalText: string;
  readonly normalizedText: string;
}

/** Normalize spacing and Unicode form while preserving punctuation and paragraph breaks. */
export function normalizeText(text: string): string {
  if (typeof text !== 'string') throw new TypeError('Text to normalize must be a string.');
  return text
    .normalize('NFC')
    .replace(/\r\n?/gu, '\n')
    .split('\n')
    .map((line) => line.replace(/[\t\f\v ]+/gu, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}

export function normalizeEntryText(text: string): NormalizationOutput {
  return Object.freeze({ originalText: text, normalizedText: normalizeText(text) });
}
