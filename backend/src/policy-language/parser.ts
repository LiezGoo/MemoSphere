import { PolicySyntaxError } from '../exceptions/index.js';
import { lexPolicy } from './lexer.js';
import type { Token, TokenType } from './token.js';

export interface SourceLocation { readonly line: number; readonly column: number; }

export type PolicySelector =
  | { readonly kind: 'all' }
  | { readonly kind: 'tagged'; readonly tag: string }
  | { readonly kind: 'mentioning'; readonly person: string };

export interface PermissionStatement {
  readonly kind: 'permission';
  readonly person: string;
  readonly allowed: boolean;
  readonly selector: PolicySelector;
  readonly level: 'existence' | 'summary' | 'full';
  readonly location: SourceLocation;
}

export interface ReleaseStatement {
  readonly kind: 'release';
  readonly title: string;
  readonly person: string;
  readonly date: string;
  readonly dateLocation: SourceLocation;
  readonly location: SourceLocation;
}

export interface CustodyStatement {
  readonly kind: 'custody';
  readonly person: string;
  /** Kept as source digits so large grammar-valid integers are not rounded. */
  readonly unavailableDays: string;
  readonly daysLocation: SourceLocation;
  readonly location: SourceLocation;
}

export interface ModeStatement {
  readonly kind: 'mode';
  readonly mode: 'verbatim' | 'light_fix' | 'review';
  readonly location: SourceLocation;
}

export type PolicyStatement = PermissionStatement | ReleaseStatement | CustodyStatement | ModeStatement;
export interface ParsedPolicy {
  readonly name: string;
  readonly statements: readonly PolicyStatement[];
  readonly location: SourceLocation;
}

function describe(token: Token): string {
  if (token.type === 'eof') return 'end of input';
  if (token.type === 'keyword' || token.type === 'punctuation') return `'${token.value}'`;
  if (token.type === 'string') return `string "${token.value}"`;
  return `${token.type} '${token.value}'`;
}

class RecursiveDescentParser {
  #index = 0;
  constructor(private readonly tokens: readonly Token[]) {}

  parseProgram(): ParsedPolicy {
    const start = this.expectKeyword('policy');
    const name = this.expectType('string', 'a policy name (STRING)').value;
    this.expectPunctuation('{');
    const statements: PolicyStatement[] = [];
    while (!this.isPunctuation('}') && this.current().type !== 'eof') statements.push(this.parseStatement());
    if (statements.length === 0) this.error('a statement', this.current());
    this.expectPunctuation('}');
    this.expectType('eof', 'end of input');
    validateIntrinsicSemantics(statements);
    return Object.freeze({ name, statements: Object.freeze(statements), location: locationOf(start) });
  }

  private parseStatement(): PolicyStatement {
    const token = this.current();
    let statement: PolicyStatement;
    if (token.type === 'identifier') statement = this.parsePermission();
    else if (this.isKeyword('release')) statement = this.parseRelease();
    else if (this.isKeyword('transfer')) statement = this.parseCustody();
    else if (this.isKeyword('default')) statement = this.parseMode();
    else this.error('a statement (permission, release, custody, or default mode)', token);
    this.expectPunctuation(';');
    return statement!;
  }

  private parsePermission(): PermissionStatement {
    const start = this.expectType('identifier', 'a person identifier');
    const person = start.value;
    this.expectKeyword('may');
    const allowed = !this.matchKeyword('not');
    this.expectKeyword('see');
    let selector: PolicySelector;
    if (this.matchKeyword('all')) {
      this.expectKeyword('entries');
      selector = Object.freeze({ kind: 'all' });
    } else {
      this.expectKeyword('entries');
      if (this.matchKeyword('tagged')) selector = Object.freeze({ kind: 'tagged', tag: this.expectType('identifier', 'a tag identifier').value });
      else {
        this.expectKeyword('mentioning');
        selector = Object.freeze({ kind: 'mentioning', person: this.expectType('identifier', 'a person identifier').value });
      }
    }
    this.expectKeyword('at');
    const levelToken = this.expectOneOfKeywords(['existence', 'summary', 'full']);
    return Object.freeze({ kind: 'permission', person, allowed, selector, level: levelToken.value as PermissionStatement['level'], location: locationOf(start) });
  }

  private parseRelease(): ReleaseStatement {
    const start = this.expectKeyword('release');
    this.expectKeyword('letter');
    const title = this.expectType('string', 'a letter title (STRING)').value;
    this.expectKeyword('to');
    const person = this.expectType('identifier', 'a person identifier').value;
    this.expectKeyword('from');
    const dateToken = this.expectType('date', 'a date (YYYY-MM-DD)');
    return Object.freeze({ kind: 'release', title, person, date: dateToken.value, dateLocation: locationOf(dateToken), location: locationOf(start) });
  }

  private parseCustody(): CustodyStatement {
    const start = this.expectKeyword('transfer');
    this.expectKeyword('custody');
    this.expectKeyword('to');
    const person = this.expectType('identifier', 'a person identifier').value;
    this.expectKeyword('if');
    this.expectKeyword('trustee');
    this.expectKeyword('unavailable');
    this.expectKeyword('for');
    const days = this.expectType('integer', 'an integer number of days');
    this.expectKeyword('days');
    return Object.freeze({ kind: 'custody', person, unavailableDays: days.value, daysLocation: locationOf(days), location: locationOf(start) });
  }

  private parseMode(): ModeStatement {
    const start = this.expectKeyword('default');
    this.expectKeyword('mode');
    const mode = this.expectOneOfKeywords(['verbatim', 'light_fix', 'review']);
    return Object.freeze({ kind: 'mode', mode: mode.value as ModeStatement['mode'], location: locationOf(start) });
  }

  private expectKeyword(value: string): Token {
    const token = this.current();
    if (token.type !== 'keyword' || token.value !== value) this.error(`"${value}"`, token);
    this.#index += 1;
    return token;
  }

  private expectOneOfKeywords<const T extends readonly string[]>(values: T): Token & { readonly value: T[number] } {
    const token = this.current();
    if (token.type !== 'keyword' || !values.includes(token.value)) this.error(`one of ${values.map((value) => `"${value}"`).join(', ')}`, token);
    this.#index += 1;
    return token as Token & { readonly value: T[number] };
  }

  private expectPunctuation(value: string): Token {
    const token = this.current();
    if (token.type !== 'punctuation' || token.value !== value) this.error(`'${value}'`, token);
    this.#index += 1;
    return token;
  }

  private expectType(type: TokenType, expected: string): Token {
    const token = this.current();
    if (token.type !== type) this.error(expected, token);
    this.#index += 1;
    return token;
  }

  private matchKeyword(value: string): boolean {
    if (!this.isKeyword(value)) return false;
    this.#index += 1;
    return true;
  }

  private isKeyword(value: string): boolean { return this.current().type === 'keyword' && this.current().value === value; }
  private isPunctuation(value: string): boolean { return this.current().type === 'punctuation' && this.current().value === value; }
  private current(): Token { return this.tokens[this.#index] ?? this.tokens.at(-1)!; }

  private error(expected: string, token: Token): never {
    const message = `line ${token.line}, column ${token.column}: expected ${expected} but found ${describe(token)}`;
    throw new PolicySyntaxError(message, token.line, token.column, expected, describe(token));
  }
}

function locationOf(token: Token): SourceLocation { return Object.freeze({ line: token.line, column: token.column }); }

function validateIntrinsicSemantics(statements: readonly PolicyStatement[]): void {
  let firstMode: ModeStatement | undefined;
  for (const statement of statements) {
    if (statement.kind === 'release' && !isRealDate(statement.date)) {
      throw new PolicySyntaxError(`line ${statement.dateLocation.line}, column ${statement.dateLocation.column}: '${statement.date}' is not a real calendar date`, statement.dateLocation.line, statement.dateLocation.column, 'a real calendar date', statement.date);
    }
    if (statement.kind === 'custody' && BigInt(statement.unavailableDays) < 1n) {
      throw new PolicySyntaxError(`line ${statement.daysLocation.line}, column ${statement.daysLocation.column}: unavailable days must be 1 or more`, statement.daysLocation.line, statement.daysLocation.column, 'an integer of 1 or more', statement.unavailableDays);
    }
    if (statement.kind === 'mode') {
      if (firstMode) throw new PolicySyntaxError(`line ${statement.location.line}, column ${statement.location.column}: a policy may have at most one default mode statement`, statement.location.line, statement.location.column, 'no additional default mode statement', 'default mode');
      firstMode = statement;
    }
  }
}

function isRealDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12) return false;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysPerMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= daysPerMonth[month - 1]!;
}

/** Parses a token stream; this function never scans or tokenizes source text. */
export function parsePolicyTokens(tokens: readonly Token[]): ParsedPolicy {
  if (tokens.length === 0 || tokens.at(-1)?.type !== 'eof') {
    const last = tokens.at(-1);
    const line = last?.line ?? 1;
    const column = last?.column ?? 1;
    throw new PolicySyntaxError(`line ${line}, column ${column}: expected end-of-file token`, line, column, 'EOF token', last ? describe(last) : 'no tokens');
  }
  return new RecursiveDescentParser(tokens).parseProgram();
}

/** Single source-to-AST entry point: source -> lexer -> token parser. */
export function parsePolicy(source: string): ParsedPolicy {
  return parsePolicyTokens(lexPolicy(source));
}
