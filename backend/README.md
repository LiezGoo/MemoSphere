# Backend

Express 5 API using TypeScript, Prisma, and MySQL. See the [root README](../README.md) for setup, environment variables, API overview, migration workflow, scripts, and security notes.

Run from the repository root with `npm run dev:backend`. Backend-only checks include `npm --workspace backend run check:env`, `typecheck`, `lint`, `test`, and the database seed/verification commands. Review Prisma migrations before applying them to any shared database. The optional [`backend/.env.example`](.env.example) shows accepted backend settings; the loader also reads root `.env` and `.env.local` first.
