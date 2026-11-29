export type TokenType = 'keyword' | 'identifier' | 'string' | 'date' | 'integer' | 'punctuation' | 'eof';

/** Offsets are zero-based UTF-16 indices; line and column are one-based. */
export interface Token {
  readonly type: TokenType;
  /** Original lexeme (string tokens exclude their surrounding quotes). */
  readonly value: string;
  readonly line: number;
  readonly column: number;
  readonly start: number;
  readonly end: number;
}

export const POLICY_KEYWORDS = Object.freeze([
  'policy', 'may', 'not', 'see', 'all', 'entries', 'tagged', 'mentioning', 'at',
  'existence', 'summary', 'full', 'release', 'letter', 'to', 'from', 'transfer',
  'custody', 'if', 'trustee', 'unavailable', 'for', 'days', 'default', 'mode',
  'verbatim', 'light_fix', 'review',
] as const);

export type PolicyKeyword = (typeof POLICY_KEYWORDS)[number];
