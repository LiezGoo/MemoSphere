import { describe, expect, it } from 'vitest';
import { LexicalError, PolicySyntaxError } from '../exceptions/index.js';
import { lexPolicy } from './lexer.js';
import { parsePolicy, parsePolicyTokens } from './parser.js';
import { POLICY_KEYWORDS, type Token } from './token.js';

const handoutSample = ` policy "Maria and Family" {
   maria may see entries mentioning maria at existence;
   maria may see entries tagged family at summary;
   release letter "To my daughter" to maria from 2040-05-01;
   transfer custody to juan_jr if trustee unavailable for 90 days;
   default mode light_fix;
 }`;

describe('policy lexer', () => {
  it('recognizes every reserved keyword in the approved handout', () => {
    expect(lexPolicy(POLICY_KEYWORDS.join(' ')).slice(0, -1).map((token) => [token.type, token.value]))
      .toEqual(POLICY_KEYWORDS.map((keyword) => ['keyword', keyword]));
  });

  it('recognizes reserved keywords without matching them inside identifiers', () => {
    const tokens = lexPolicy('may mayday light_fix light_fix2 review reviewable');
    expect(tokens.slice(0, -1).map(({ type, value }) => [type, value])).toEqual([
      ['keyword', 'may'], ['identifier', 'mayday'], ['keyword', 'light_fix'],
      ['identifier', 'light_fix2'], ['keyword', 'review'], ['identifier', 'reviewable'],
    ]);
  });

  it('recognizes identifiers, strings, dates, integers, punctuation, and EOF', () => {
    const tokens = lexPolicy('maria juan_jr "a #; b" 2040-05-01 00090 { };');
    expect(tokens.map(({ type, value }) => [type, value])).toEqual([
      ['identifier', 'maria'], ['identifier', 'juan_jr'], ['string', 'a #; b'],
      ['date', '2040-05-01'], ['integer', '00090'], ['punctuation', '{'],
      ['punctuation', '}'], ['punctuation', ';'], ['eof', ''],
    ]);
  });

  it('skips # comments while preserving following token positions', () => {
    const tokens = lexPolicy('policy # ignored\n  maria;');
    expect(tokens.map((token) => token.value)).toEqual(['policy', 'maria', ';', '']);
    expect(tokens[1]).toMatchObject({ line: 2, column: 3 });
  });

  it('tracks offsets and columns across tabs, CRLF, and Unicode code points', () => {
    const source = '\tpolicy\r\n"😀";';
    const tokens = lexPolicy(source);
    expect(tokens[0]).toMatchObject({ line: 1, column: 5, start: 1, end: 7 });
    expect(tokens[1]).toMatchObject({ type: 'string', line: 2, column: 1, start: 9, end: 13 });
    expect(tokens[2]).toMatchObject({ value: ';', line: 2, column: 4, start: 13, end: 14 });
    expect(tokens[3]).toMatchObject({ type: 'eof', line: 2, column: 5, start: 14, end: 14 });
  });

  it('accepts printable string contents and treats backslash as an ordinary character', () => {
    expect(lexPolicy('"a\\n b"')[0]?.value).toBe('a\\n b');
    expect(lexPolicy('""')[0]).toMatchObject({ type: 'string', value: '' });
  });

  it.each([
    ['@', 'unexpected-character', 1, 1],
    ['Maria', 'invalid-identifier', 1, 1],
    ['_name', 'invalid-identifier', 1, 1],
    ['"unterminated', 'unterminated-string', 1, 1],
    ['"line\nbreak"', 'unterminated-string', 1, 1],
    ['2040-5-01', 'malformed-date', 1, 1],
    ['12days', 'invalid-integer', 1, 1],
    ['.', 'unexpected-character', 1, 1],
  ])('reports lexical error category and source location for %j', (source, category, line, column) => {
    try { lexPolicy(source); throw new Error('Expected lexing to fail'); }
    catch (error) {
      expect(error).toBeInstanceOf(LexicalError);
      expect(error).toMatchObject({ category, line, column });
      expect((error as Error).message).toContain(`line ${line}, column ${column}`);
    }
  });

  it('reports errors at their original positions after comments and strings', () => {
    for (const [source, column] of [['# ignored\n  @', 3], ['"ok" @', 6]] as const) {
      expect(() => lexPolicy(source)).toThrow(expect.objectContaining({ line: source.startsWith('#') ? 2 : 1, column }));
    }
  });
});

describe('policy parser', () => {
  it('lexes and parses the exact Sample Policy from docs/grammar.pdf', () => {
    const tokens = lexPolicy(handoutSample);
    expect(tokens[0]).toMatchObject({ type: 'keyword', value: 'policy', line: 1, column: 2 });
    expect(tokens[1]).toMatchObject({ type: 'string', value: 'Maria and Family', line: 1, column: 9 });
    expect(tokens.find((token) => token.value === 'maria')).toMatchObject({ type: 'identifier', line: 2, column: 4 });
    const parsed = parsePolicyTokens(tokens);
    expect(parsed.name).toBe('Maria and Family');
    expect(parsed.statements.map((statement) => statement.kind)).toEqual(['permission', 'permission', 'release', 'custody', 'mode']);
    expect(parsed.statements[0]).toMatchObject({ kind: 'permission', person: 'maria', allowed: true, selector: { kind: 'mentioning', person: 'maria' }, level: 'existence' });
    expect(parsed.statements[1]).toMatchObject({ kind: 'permission', selector: { kind: 'tagged', tag: 'family' }, level: 'summary' });
    expect(parsed.statements[2]).toMatchObject({ kind: 'release', title: 'To my daughter', person: 'maria', date: '2040-05-01' });
    expect(parsed.statements[3]).toMatchObject({ kind: 'custody', person: 'juan_jr', unavailableDays: '90' });
    expect(parsed.statements[4]).toMatchObject({ kind: 'mode', mode: 'light_fix' });
    expect(parsePolicy(handoutSample)).toEqual(parsed);
  });

  it('accepts all entries and may-not permission forms', () => {
    const parsed = parsePolicy('policy "X" { maria may not see all entries at full; }');
    expect(parsed.statements[0]).toMatchObject({ kind: 'permission', person: 'maria', allowed: false, selector: { kind: 'all' }, level: 'full' });
  });

  it('consumes a lexer token stream and requires its EOF token', () => {
    const tokens = lexPolicy('policy "X" { maria may see all entries at full; }');
    expect(parsePolicyTokens(tokens).name).toBe('X');
    expect(() => parsePolicyTokens(tokens.slice(0, -1))).toThrow(PolicySyntaxError);
    expect(() => parsePolicyTokens([])).toThrow(PolicySyntaxError);
  });

  it('reports the approved expected alternatives and exact line and column', () => {
    const source = 'policy "X" {\n  default mode fancy;\n}';
    try { parsePolicy(source); throw new Error('Expected parsing to fail'); }
    catch (error) {
      expect(error).toBeInstanceOf(PolicySyntaxError);
      expect(error).toMatchObject({ line: 2, column: 16 });
      expect((error as Error).message).toContain('expected one of "verbatim", "light_fix", "review" but found identifier');
    }
  });

  it.each([
    ['policy "X" { maria may see entries tagged family; }', 1, 49, '"at"'],
    ['policy "X" {\n  default mode review\n}', 3, 1, "';'"],
    ['policy "X" { }', 1, 14, 'a statement'],
    ['policy "X" { release letter to maria from 2040-05-01; }', 1, 29, 'a letter title (STRING)'],
    ['policy "X" { maria may see all entries at full; };', 1, 50, 'end of input'],
  ])('rejects malformed grammar with a location and expectation', (source, line, column, expected) => {
    try { parsePolicy(source); throw new Error('Expected parsing to fail'); }
    catch (error) {
      expect(error).toBeInstanceOf(PolicySyntaxError);
      expect(error).toMatchObject({ line, column });
      expect((error as Error).message).toContain(expected);
    }
  });

  it('rejects impossible dates, zero custody days, and duplicate default modes after parsing', () => {
    expect(() => parsePolicy('policy "X" { release letter "Hi" to maria from 2040-13-01; }')).toThrow(/not a real calendar date/u);
    expect(() => parsePolicy('policy "X" { transfer custody to maria if trustee unavailable for 0 days; }')).toThrow(/1 or more/u);
    expect(() => parsePolicy('policy "X" { default mode review; default mode verbatim; }')).toThrow(/at most one/u);
  });

  it('rejects empty source and unexpected EOF as syntax errors', () => {
    expect(() => parsePolicy('')).toThrow(PolicySyntaxError);
    expect(() => parsePolicy('policy "X" { maria may see all entries at full;')).toThrow(PolicySyntaxError);
  });

  it('accepts comments between grammar elements', () => {
    const parsed = parsePolicy('policy "X" { # comment\n maria may see all entries at full; }');
    expect(parsed.statements).toHaveLength(1);
  });
});

// Compile-time assertion that parser tests can supply only lexer Token values.
const _tokenTypeCheck: readonly Token[] = lexPolicy('policy "X" { maria may see all entries at full; }');
void _tokenTypeCheck;
