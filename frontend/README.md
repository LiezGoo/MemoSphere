# Frontend

Next.js 15 / React 19 application for MemoSphere. See the [root README](../README.md) for setup, environment variables, architecture, scripts, security notes, and API overview.

Run from the repository root with `npm run dev:frontend`. Frontend-only scripts are `npm --workspace frontend run build`, `typecheck`, `lint`, and `check:nav-consistency`. Configure local browser-visible values in `frontend/.env.local` using [`frontend/.env.example`](.env.example); never put server secrets in `NEXT_PUBLIC_*` variables.
