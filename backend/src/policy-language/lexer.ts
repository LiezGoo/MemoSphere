import { LexicalError } from '../exceptions/index.js';
import { POLICY_KEYWORDS, type Token } from './token.js';

const keywordSet: ReadonlySet<string> = new Set(POLICY_KEYWORDS);
const identifierPart = /^[a-z0-9_]$/u;
const digit = /^[0-9]$/u;
const printableControl = /[\p{Cc}\p{Zl}\p{Zp}]/u;

/** Lexes the approved docs/grammar.pdf policy grammar; comments are skipped. */
export function lexPolicy(source: string): readonly Token[] {
  if (typeof source !== 'string') throw new TypeError('Policy source must be a string.');
  const tokens: Token[] = [];
  let offset = 0;
  let line = 1;
  let column = 1;

  const point = () => String.fromCodePoint(source.codePointAt(offset)!);
  const advance = () => {
    const current = source[offset]!;
    if (current === '\r') {
      offset += source[offset + 1] === '\n' ? 2 : 1;
      line += 1;
      column = 1;
      return;
    }
    if (current === '\n') {
      offset += 1;
      line += 1;
      column = 1;
      return;
    }
    if (current === '\t') {
      offset += 1;
      column = Math.floor((column - 1) / 4 + 1) * 4 + 1;
      return;
    }
    offset += point().length;
    column += 1;
  };
  const fail = (category: string, message: string, startLine: number, startColumn: number, lexeme?: string): never => {
    throw new LexicalError(message, startLine, startColumn, category, lexeme);
  };
  const add = (type: Token['type'], value: string, start: number, startLine: number, startColumn: number) => {
    tokens.push(Object.freeze({ type, value, line: startLine, column: startColumn, start, end: offset }));
  };

  while (offset < source.length) {
    const current = point();
    if (current === ' ' || current === '\t' || current === '\r' || current === '\n') {
      advance();
      continue;
    }
    if (current === '#') {
      while (offset < source.length && source[offset] !== '\r' && source[offset] !== '\n') advance();
      continue;
    }

    const start = offset;
    const startLine = line;
    const startColumn = column;

    if (current === '"') {
      advance();
      const contentStart = offset;
      while (offset < source.length && point() !== '"') {
        const char = point();
        if (char === '\r' || char === '\n') fail('unterminated-string', `Unterminated string at line ${startLine}, column ${startColumn}.`, startLine, startColumn, source.slice(start, offset));
        if (printableControl.test(char)) fail('invalid-string-character', `Non-printable character in string at line ${line}, column ${column}.`, line, column, char);
        advance();
      }
      if (offset >= source.length) fail('unterminated-string', `Unterminated string at line ${startLine}, column ${startColumn}.`, startLine, startColumn, source.slice(start));
      const value = source.slice(contentStart, offset);
      advance();
      add('string', value, start, startLine, startColumn);
      continue;
    }

    if (digit.test(current)) {
      let end = offset;
      while (end < source.length && /[0-9-]/u.test(source[end]!)) end += 1;
      const numericLexeme = source.slice(offset, end);
      if (numericLexeme.includes('-')) {
        if (!/^\d{4}-\d{2}-\d{2}$/u.test(numericLexeme)) {
          fail('malformed-date', `Malformed date literal '${numericLexeme}' at line ${startLine}, column ${startColumn}.`, startLine, startColumn, numericLexeme);
        }
        for (let i = 0; i < numericLexeme.length; i += 1) advance();
        if (offset < source.length && (/[a-zA-Z0-9_-]/u.test(source[offset]!))) {
          const malformed = source.slice(start, offset + 1);
          fail('malformed-date', `Malformed date literal '${malformed}' at line ${startLine}, column ${startColumn}.`, startLine, startColumn, malformed);
        }
        add('date', numericLexeme, start, startLine, startColumn);
        continue;
      }
      while (offset < end) advance();
      if (offset < source.length && /[a-zA-Z_]/u.test(source[offset]!)) {
        const malformed = source.slice(start, offset + 1);
        fail('invalid-integer', `Invalid integer '${malformed}' at line ${startLine}, column ${startColumn}.`, startLine, startColumn, malformed);
      }
      add('integer', numericLexeme, start, startLine, startColumn);
      continue;
    }

    if (/^[a-z]$/u.test(current)) {
      advance();
      while (offset < source.length && identifierPart.test(point())) advance();
      const value = source.slice(start, offset);
      add(keywordSet.has(value) ? 'keyword' : 'identifier', value, start, startLine, startColumn);
      continue;
    }

    if (/^[A-Z_]$/u.test(current)) {
      advance();
      while (offset < source.length && /[A-Za-z0-9_]/u.test(point())) advance();
      const lexeme = source.slice(start, offset);
      fail('invalid-identifier', `Invalid identifier '${lexeme}' at line ${startLine}, column ${startColumn}; identifiers must start with a lower-case letter.`, startLine, startColumn, lexeme);
    }

    if (current === '{' || current === '}' || current === ';') {
      advance();
      add('punctuation', current, start, startLine, startColumn);
      continue;
    }

    fail('unexpected-character', `Unexpected character '${current}' at line ${startLine}, column ${startColumn}.`, startLine, startColumn, current);
  }

  tokens.push(Object.freeze({ type: 'eof', value: '', line, column, start: offset, end: offset }));
  return Object.freeze(tokens);
}
