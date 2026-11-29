# Legacy Policy Language

The approved grammar and sample programs are in [`docs/grammar.pdf`](../../../docs/grammar.pdf). The lexer and recursive-descent parser here implement that source directly; grammar changes require updating the handout first.

- `token.ts` defines keyword and token categories, one-based line/column positions, and zero-based UTF-16 offsets with exclusive `end` positions.
- `lexer.ts` recognizes the handout's reserved lowercase keywords, lowercase identifiers, one-line quoted strings, `YYYY-MM-DD` date lexemes, digit-only integers, `{`, `}`, `;`, and `#` line comments. Comments are skipped. Tabs advance to the next four-column tab stop. Strings have no escape syntax in the approved grammar; backslashes are ordinary printable characters.
- `parser.ts` consumes only lexer tokens and implements `program`, `statement`, permission, selector, release, custody/condition, and default-mode productions. The AST is a discriminated union. It also applies the handout's intrinsic post-parse checks for real calendar dates, positive custody days, and one default mode maximum.
- `parsePolicy` is the source-to-AST entry point (`source -> lexer -> parser`); `parsePolicyTokens` exposes token-stream parsing for independent parser tests.

`/api/policies/validate` now reports grammar validity and the parsed AST. Policy creation rejects lexical/syntax/intrinsic-semantic errors before storing a policy, and stored policies remain drafts with `NOT_COMPILED` status. The handout's remaining checks (registered-person identity and matching a letter in the vault) need a domain mapping that the current schema does not define. They are not claimed as validated here.

The handout illustrates facts named `allow/3`, `deny/3`, `letter_release/3`, `custody_transfer/2`, and `default_mode/1`. The current Prolog rules instead consume `grant/3`, `deny/3`, and `release/3`, with different selector terms. This task does not invent a mapping or write facts; a reviewed compiler/interpreter integration must reconcile that contract before policies can affect access. The current deny-by-default Prolog rules remain unchanged.
