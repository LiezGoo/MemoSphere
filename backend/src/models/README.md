# Domain Models

This folder contains domain classes separate from Prisma persistence records. The approved class diagram was not present in the repository when these classes were added, so this implementation follows the explicit task requirements, the project proposal's FR-03/FR-04, and fields already present in `backend/prisma/schema.prisma`. Team confirmation is still needed before claiming diagram compliance.

## Classes

- `Owner` holds a matching `Vault` and delegates entry storage and gated reads.
- `Beneficiary` holds one `Protocol` and delegates grant operations.
- `Protocol` is associated with one owner and one beneficiary, holds grants, and becomes read-only after `freeze` records the death trigger.
- `Grant` validates the persisted grant identifiers/status/dates and uses the access levels already named by `backend/src/access/rules.pl`.
- `Vault<T>` keeps entries in a private map, accepts append-only additions by its owner ID, and returns defensive copies only after an injected access gate permits the read. The gate must be backed by trusted server-side authorization; the domain class is not an authentication boundary.
- `Entry` is the shared immutable base for `DiaryEntry` and `LetterOfWishes`. It owns date, text, and defensive tag values and provides render, describe, summary, and a basic content-presence/readability check.
- `entry-mappers.ts` maps the current Prisma record shapes to/from domain entry objects. It does not change API routes or persistence behavior.

## Persistence boundary and design questions

No Prisma schema, migration, route, or API contract was changed. `Owner.vault` is optional in Prisma while a constructed domain Owner requires its Vault. Prisma `Protocol` has no beneficiary relation and `Grant` has no protocol ID, so the new Beneficiary–Protocol–Grant object graph is not currently persisted as a graph. A persistence mapper and a team-approved diagram are needed before integrating or changing those relationships in the database.

The project documents access-level names but not a separate grant-action catalogue. The domain `Grant.allowedActions` currently accepts only `existence`, `summary`, and `full`; confirm this interpretation with the team against the missing diagram before storing these classes through a mapper.

The Letter of Wishes table stores `ownerId`, `title`, `content`, and timestamps. Release timing and beneficiary identity belong to the legacy policy/beneficiary records in the current schema, so the LetterOfWishes class does not duplicate those fields. Letter tags exist in the domain contract but cannot be persisted by the current letter schema; the mapper rejects tagged letters rather than silently discarding tags. Confirm these boundaries against the approved diagram.
