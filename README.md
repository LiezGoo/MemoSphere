# MemoSphere

MemoSphere is a personal diary application with writing assistance, voice transcription, media attachments, AI chat, and owner-controlled legacy sharing. This repository contains a Next.js frontend, an Express API, and a Prisma schema for MySQL.

## Features

- Account registration, login, email verification, password recovery, and optional face login.
- Diary entries with text or voice input, writing modes, emotion metadata, favorites, tags, and archive/restore flows.
- Dashboard, timeline, life countdown, profile, activity log, and notifications.
- AI diary conversations with diary-entry citations, plus Gemini-backed writing assistance and emotion classification.
- Photo uploads through signed Cloudinary requests; audio transcription through Groq.
- Owner-managed beneficiaries, legacy policies, release and cooling-off workflows, audit records, and Letters of Wishes.
- Google Drive file management with per-user OAuth and encrypted token storage: browse accessible file metadata, upload files, and preview, download, rename, or move MemoSphere uploads to Drive trash. Other Drive files can be opened in Google Drive.
- Saved YouTube playlists and video references.

Feature availability depends on optional provider configuration. Face login additionally requires browser camera access and server key configuration.

## Tech stack and services

| Area | Implementation |
| --- | --- |
| Frontend | Next.js 15, React 19, TypeScript, Tailwind CSS, React Hook Form, Zod |
| Backend | Express 5, TypeScript, Zod |
| Data | MySQL, Prisma 6 |
| AI / speech | Google Gemini (`@google/genai`), Groq API for Whisper transcription |
| Media / messaging | Cloudinary, Gmail SMTP (optional Brevo, SMTP, and log modes) |
| External browser integration | Google OAuth client ID for Drive; YouTube references/embeds |
| Scheduled calls | GitHub Actions calls the internal release-job endpoint |

## Architecture

```mermaid
flowchart LR
  Browser[Browser / Next.js] -->|same-origin proxy or API requests| API[Express API]
  API --> DB[(MySQL via Prisma)]
  API --> Gemini[Gemini API]
  API --> Groq[Groq transcription API]
  API --> Cloudinary[Cloudinary]
  API --> Mail[Gmail SMTP or configured provider]
  API --> Google[Google Drive OAuth and Drive API]
  Browser --> YouTube[YouTube embeds]
  Actions[GitHub Actions schedule] -->|POST /api/internal/jobs/run| API
```

The frontend lives in `frontend/`; API routes and data access live in `backend/`. Prisma schema and migrations are under `backend/prisma/`. The Next middleware can proxy API requests using `BACKEND_URL` or `NEXT_PUBLIC_API_BASE_URL`; the backend validates configured frontend origins and uses credentialed cookies.

### Feature-oriented organization

MemoSphere uses a pragmatic feature-oriented (domain-first) structure, rather than a strict vertical-slice layout across every layer. Backend routes, services, validation, and tests are grouped by domain under `backend/src/modules/` (for example, `files`, `diary`, and `beneficiary`). Frontend routes and shared UI, API-client, and type code remain in their existing shared locations; feature-specific UI and client behavior can be grouped under `frontend/src/features/`.

This approach was chosen to keep each domain's backend behavior cohesive and easy to find and test, while allowing common frontend and infrastructure code to be reused. It reduces cross-domain coupling without forcing every small or shared piece into a separate feature package or service.

### Core data model

```mermaid
erDiagram
  User ||--o| Owner : owns
  User ||--o{ AuthSession : has
  Owner ||--o{ DiaryEntry : writes
  Owner ||--o{ Beneficiary : invites
  Owner ||--o{ LegacyPolicy : configures
  Beneficiary ||--o{ LegacyPolicy : receives
  Owner ||--o{ AccessPolicy : configures
  Beneficiary ||--o{ AccessPolicy : receives
  Owner ||--o{ LetterOfWishes : writes
  Owner ||--o{ AIConversation : has
  AIConversation ||--o{ AIMessage : contains
  DiaryEntry ||--o{ EntryPhoto : attaches
  DiaryEntry ||--o{ EntryVersion : versions
```

The schema also includes sessions, notifications, face-login records, grants, audit logs, files, playlists, and the email outbox. See [`backend/prisma/schema.prisma`](backend/prisma/schema.prisma) for the complete model and relations.

## Getting started

### Prerequisites

- Node.js and npm (the repository does not pin supported versions; confirm the team baseline).
- MySQL compatible with the Prisma schema (`provider = "mysql"`).
- Optional providers as needed for the features above.

No Node version file or `engines` constraint is present. SWI-Prolog appears in policy-related documentation, but the active `/api/policies/validate` endpoint currently returns unavailable; it is not required for basic local startup.

### Install and configure

```sh
npm install
```

Copy `.env.example` to `.env` for backend settings and `frontend/.env.example` to `frontend/.env.local` for browser-visible settings. The backend loader also reads `.env.local` at the repository root and `backend/.env`; existing shell variables take precedence. Never commit local environment files. Root `.gitignore` ignores `.env`, `.env.local`, and `.env.*`, while allowing example files.

Set a local MySQL URL in `DATABASE_URL`. `LOCAL_DATABASE_URL` overrides it outside production when present. Root environment examples use placeholders only. `NEXT_PUBLIC_*` values are embedded into frontend code and must not contain secrets.

### Database setup

Review the target database and migration SQL before applying changes. This repository contains committed migrations; the backend does not automatically apply them at startup.

```sh
npx prisma migrate deploy --schema backend/prisma/schema.prisma
npx prisma generate --schema backend/prisma/schema.prisma
npm --workspace backend run db:seed
npm --workspace backend run db:verify
```

`db:seed` uses the Prisma seed configured in the backend package. `db:verify` performs a CRUD verification against the configured database. Do not run `prisma migrate reset` or destructive database commands against a shared or production database. For a schema change, review the schema and migration SQL, create a migration in a disposable local database, then apply reviewed migrations with `migrate deploy`.

### Run locally

```sh
npm run dev:frontend
npm run dev:backend
```

Run each command in a separate terminal. Frontend defaults to Next.js port 3000; backend defaults to port 4000. Backend startup requires `DATABASE_URL` and validates mail configuration. `MAIL_MODE=log` suppresses delivery, while `MAIL_PROVIDER=log` avoids provider credentials during local development; configured provider settings are validated even when mail mode is `log`.

## Environment variables

| Variable | Used by | Purpose / default |
| --- | --- | --- |
| `NODE_ENV` | Backend | `development` by default; controls production behavior. |
| `BACKEND_PORT` / `PORT` | Backend | API port; defaults to 4000. `PORT` takes precedence. |
| `FRONTEND_URL` | Backend | Allowed frontend origin; defaults to `http://localhost:3000`. |
| `APP_URL` | Backend | Public application URL used in email links. Required in production; local development may use `http://localhost:3000`. |
| `DATABASE_URL` | Backend / Prisma | MySQL connection URL; required to start. |
| `LOCAL_DATABASE_URL` | Backend | Optional non-production override for `DATABASE_URL`. |
| `AUTH_COOKIE_SAMESITE` | Backend | `lax`, `strict`, or `none`; defaults to `lax` outside production and `none` in production. |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Backend | Optional Gemini key and model; model defaults to `gemini-3.1-flash-lite`. |
| `GROQ_API_KEY` / `GROQ_STT_MODEL` | Backend | Optional transcription key and model; default model `whisper-large-v3`. |
| `TRANSCRIPTION_MAX_FILE_SIZE_MB` | Backend | Maximum recording size; defaults to 25 MB, allowed 1–25. |
| `TRANSCRIPTION_MAX_DURATION_SECONDS` | Backend | Maximum recording duration; defaults to 600 seconds, allowed 1–1800. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Backend | Optional signed photo upload configuration. Keep the API secret server-side. |
| `FACE_TEMPLATE_KEY` | Backend | Optional base64-encoded 32-byte encryption key required for face login enrollment/verification. |
| `FACE_MATCH_THRESHOLD` | Backend | Face match threshold; defaults to 0.52, allowed 0.1–1. |
| `MAIL_PROVIDER` | Backend | `gmail` (default), `brevo`, `smtp`, or `log`. The old `resend` value is accepted as a migration alias for Gmail. |
| `MAIL_MODE` | Backend | `log` (default) or `send`. |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | Backend | Gmail account and 16-character App Password used by Gmail SMTP. |
| `BREVO_API_KEY`, `MAIL_FROM_EMAIL`, `MAIL_FROM_NAME` | Backend | Brevo configuration; sender name defaults to MemoSphere. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Backend | Optional separate SMTP provider configuration. |
| `CRON_SECRET` | Backend / GitHub Actions | Optional secret used to authorize the internal job endpoint; workflow expects repository secret. |
| `NEXT_PUBLIC_API_BASE_URL` | Frontend | Public backend origin for direct media URLs; use `http://localhost:4000` only for local development. |
| `BACKEND_URL` | Frontend server | Backend origin used by Next rewrites and middleware; takes precedence over `NEXT_PUBLIC_API_BASE_URL`. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Backend | Google OAuth web application credentials. Keep the secret on the backend only. |
| `GOOGLE_OAUTH_REDIRECT_URI` | Backend | Exact OAuth callback page; locally defaults to `http://localhost:3000/google-drive/callback`, required in production. |
| `GOOGLE_TOKEN_ENCRYPTION_KEY` | Backend | Stable secret with at least 32 random characters used to encrypt stored Drive tokens. Changing it makes existing connections unreadable; users must reconnect. |

The internal mail test endpoint is `POST /api/internal/test-email` with JSON `{"to":"recipient@example.com"}` and the `x-cron-secret` header. It is protected by `CRON_SECRET`; it sends a real test email through the configured Gmail account.

Legacy `AI_PROVIDER_API_KEY`, `AI_MODEL_ID`, and `AI_TRANSCRIPTION_*` entries in earlier examples are not read by active request paths; use Gemini and Groq variables above. No credentials belong in this README.

## Third-party services

- **Gemini:** powers writing modes, emotion classification, and AI chat when `GEMINI_API_KEY` is configured.
- **Groq:** provides audio transcription when `GROQ_API_KEY` is configured.
- **Cloudinary:** photo uploads require all three Cloudinary settings. Backend code accepts authenticated JPG/JPEG, PNG, and WebP images up to 5 MB, with up to five selected per signature request.
- **Google Drive:** configure backend OAuth credentials, callback URI, and token encryption key. The frontend does not need a Drive client ID or secret; the backend performs OAuth and Drive API requests.
- **YouTube:** playlists and video references are stored by the app and embedded by the browser; no YouTube API key is referenced in active source.
- **Email:** set the provider and sender credentials, then set `MAIL_MODE=send` to enable delivery. With defaults, mail stays in log mode. No third-party delivery quota is asserted here.
- **Scheduled jobs:** `.github/workflows/run-jobs.yml` runs every 15 minutes and can be manually dispatched. Configure GitHub Actions secrets `CRON_SECRET` and `BACKEND_URL` to call the API.

### Google Drive deployment checklist

Configure these values on **Render** (never put the client secret or token key in Vercel):

| Render variable | Production value |
| --- | --- |
| `GOOGLE_CLIENT_ID` | OAuth 2.0 web application client ID from Google Cloud |
| `GOOGLE_CLIENT_SECRET` | Secret paired with that client ID |
| `GOOGLE_OAUTH_REDIRECT_URI` | `https://memo-sphere-omega.vercel.app/google-drive/callback` |
| `GOOGLE_TOKEN_ENCRYPTION_KEY` | A randomly generated secret with at least 32 characters |
| `FRONTEND_URL` | `https://memo-sphere-omega.vercel.app` |

On **Vercel**, set the server-side `BACKEND_URL` to `https://memosphere.onrender.com` so Next.js proxies same-origin `/api/*` requests and forwards the authenticated MemoSphere session cookie. If `NEXT_PUBLIC_API_BASE_URL` is set, set it to that same production backend origin (never localhost); the server-side `BACKEND_URL` takes precedence for rewrites and middleware. The Drive flow needs no frontend Google client ID; `NEXT_PUBLIC_GOOGLE_CLIENT_ID` remains relevant only to the separate optional trusted-beneficiary sign-in flow. Do not set OAuth secrets as `NEXT_PUBLIC_*`.

In **Google Cloud Console**, use a Web application OAuth client. Add `https://memo-sphere-omega.vercel.app` as an authorized JavaScript origin and add the exact production callback above as an authorized redirect URI. For localhost development, add `http://localhost:3000` as an origin and `http://localhost:3000/google-drive/callback` as a redirect URI. If optional trusted-beneficiary Google sign-in is enabled, preserve its existing frontend-origin redirect URI too. Enable the Google Drive API in the project associated with `GOOGLE_CLIENT_ID` and configure/publish the OAuth consent screen. MemoSphere requests `drive.file` for files it creates and `drive.metadata.readonly` to list file metadata, plus `openid email`; it does not request content access to every existing Drive file. After deploying this scope change, connected users must select **Update Drive access** in Files and approve the new scope. Existing refresh tokens do not gain newly requested scopes automatically. If users later need in-app preview/download for arbitrary files they did not create with MemoSphere, that requires a broader read scope and a separate consent review; otherwise those files can be opened in Google Drive.

Apply the pending Google Drive OAuth and file-sync migrations to the deployed database using the normal reviewed Prisma migration workflow before releasing the backend. The file-sync migration adds an `is_drive_managed` column with a non-destructive default so existing file records retain their current actions. The backend reports Drive as unconfigured until all required Render values are present.

## Scripts

Run from the repository root unless noted.

| Command | Effect |
| --- | --- |
| `npm run dev:frontend` | Starts the frontend dev server. |
| `npm run dev:backend` | Checks backend environment, then starts the API watcher. |
| `npm run build` | Builds frontend then backend. |
| `npm run build:frontend` / `npm run build:backend` | Builds one workspace. |
| `npm run typecheck` | Type-checks frontend and backend. |
| `npm run lint` | Lints both workspaces. |
| `npm run test` | Runs backend Vitest suite. |
| `npm --workspace frontend run check:nav-consistency` | Checks frontend navigation consistency. |
| `npm --workspace backend run check:env` | Checks required backend environment and mail configuration. |
| `npm --workspace backend run db:seed` | Runs Prisma seed. |
| `npm --workspace backend run db:verify` | Runs database CRUD verification. |
| `npm --workspace backend run simulate:release` | Runs release simulation script; inspect its configuration before use. |
| `npm run format` | Rewrites supported repository files with Prettier. |

## API overview

All routes are mounted in `backend/src/app.ts`; most feature routes require the authenticated session. Exact methods and paths can change with the route modules. This table is a high-level index, not a generated OpenAPI contract.

| Prefix / endpoint | Methods and purpose |
| --- | --- |
| `/health` | `GET` health response. |
| `/api/auth` | `POST /register`, `/login`, `/logout`; `GET /me`. |
| `/api/auth/face` | `POST /challenge`, `/verify`, `/enroll`; `GET /status`; `DELETE /enroll`. |
| `/api/diary` | Entry CRUD plus favorite, archive, restore, and emotion actions; photo signatures and attachment operations; writing mode processing/revisions. |
| `/api/transcribe` and `/api/diary/transcribe` | `POST /` authenticated audio transcription. |
| `/api/ai` | Conversation CRUD and message creation. |
| `/api/dashboard`, `/api/activity-logs`, `/api/profile`, `/api/settings` | Dashboard, activity, profile/avatar/password/account, and settings operations. |
| `/api/life-countdown`, `/api/notifications` | Countdown and notification read/update operations. |
| `/api/beneficiaries`, `/api/legacy`, `/api/beneficiary-portal` | Beneficiary management, policy release workflows, and beneficiary access. |
| `/api/policies` | Access policy list/create and validation endpoint (validation is currently unavailable). |
| `/api/letter-of-wishes` | Read/write Letter of Wishes. |
| `/api/files` | Google Drive connection, file listing/synchronization and upload, file actions, plus playlist CRUD. |
| `/api/internal/jobs/run` | `POST`, protected by `X-Cron-Secret`; executes scheduled legacy jobs. |

## Deployment

No Vercel, Render, container, or hosting deployment configuration is present in the repository. Production hosts, branch triggers, build/root directories, and exact frontend/backend deployment commands are TODO: confirm with maintainers. The code supports separate frontend/backend origins through environment configuration; configure production origins, secure cookies, database, and provider secrets in the chosen platforms.

## Security and privacy

- Keep server credentials in backend runtime configuration and never expose them through `NEXT_PUBLIC_*` variables.
- Authentication uses bcrypt password hashes and HTTP-only session cookies; the server stores session token hashes. See [`docs/security.md`](docs/security.md).
- Mutating requests enforce same-origin checks where configured, and API CORS allows the configured frontend origin.
- AI retrieval is server-side and scoped through application authorization; do not give models direct database access.
- Diary content is personal data. Review provider data handling and retention before enabling external services. Email templates should not include diary contents.
- Face-login templates are encrypted using `FACE_TEMPLATE_KEY`; protect and back up that key according to the deployment policy.
- The internal jobs endpoint requires `X-Cron-Secret`; configure the same secret in the backend and GitHub Actions.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Backend exits before listening | Set `DATABASE_URL`, verify MySQL connectivity, and run `npm --workspace backend run check:env`. |
| Frontend cannot reach API | Check `NEXT_PUBLIC_API_BASE_URL` and/or server-side `BACKEND_URL`, backend port, and `FRONTEND_URL`. Restart Next after env changes. |
| Photo uploads unavailable | Set all Cloudinary variables; uploads also enforce supported format and size limits. |
| Transcription or Gemini feature unavailable | Configure the corresponding provider key. Other pages can run without optional AI keys. |
| Email is not sent | Default `MAIL_MODE=log` disables delivery. Check `MAIL_PROVIDER`, sender variables, and provider credentials before enabling `send`. |
| Database schema missing | Review pending migrations, then apply reviewed migrations with `prisma migrate deploy`; startup only logs missing tables. |
| Drive integration unavailable | Check the backend Drive configuration variables and exact OAuth redirect URI in Google Cloud Console. |

## Team members

The project team consists of the following members.
| No. | Full Name | Role |
| --- | --- | --- |
| 1 | Liezel Anne Guim | Full Stack Developer |
| 2 | Rechelle Casinto | Documentation |
| 3 | Ivy Porcado| QA Tester |
| 4 | Von Eiron Abion | UI/UX |
| 5 | Lorenz Felonia | Documentation |

## Repository structure

The paths below reflect the current repository. The policy-language directory contains the project's grammar and policy-language materials; Prolog materials are currently documentation placeholders, and no `.pl` source files are present yet.

```text
MemoSphere/
├── .github/workflows/       # GitHub Actions scheduled job
├── backend/
│   ├── prisma/               # Prisma schema, migrations, and seed
│   └── src/
│       ├── ...               # Express API source (TypeScript)
│       ├── policy-language/  # Policy-language / grammar materials
│       └── prolog/           # Prolog rules and knowledge-base area
├── docs/                     # Architecture, setup, API, security, and design docs
├── frontend/                 # Next.js and React application (TypeScript)
├── reports/                  # Project reports and generated report outputs
├── tests/                    # Test guidance and testing resources
├── package.json              # npm workspaces and root scripts
└── README.md                 # Project and collaboration guide
```

The `reports/` directory is reserved for project reports; it is currently empty. Do not place secrets, local environment files, build output, or personal diary data in the repository.

## Branching strategy

| Branch | Purpose |
| --- | --- |
| `main` | Stable and approved project version. |
| `develop` | Integration branch for completed features. |
| `feature/<feature-name>` | Development of a new feature. |
| `fix/<issue-name>` | Bug fixes. |
| `docs/<description>` | Documentation updates. |

For each assigned task, start from the latest `develop`, create a separate task branch, implement and test the change, then commit and push that branch. Open a pull request (PR) targeting `develop`. Team members review the diff and checks; merge only after approval and successful relevant checks. Promote reviewed, tested work from `develop` to `main` when the team approves a stable release. Never commit directly to shared branches for routine task work.

## Commit message convention

Use this format:

```text
<type>: <short description>
```

| Type | Description | Example |
| --- | --- | --- |
| `feat` | New functionality | `feat: add Prolog knowledge base` |
| `fix` | Bug fixes | `fix: correct grammar validation` |
| `docs` | Documentation changes | `docs: update project README` |
| `test` | Adding or modifying tests | `test: add grammar test cases` |
| `refactor` | Code restructuring without changing functionality | `refactor: organize source code` |

Keep the description short and specific. Consistent messages make the project history easier to scan, help reviewers understand each change, and support reliable version tracking.

## Git collaboration workflow

The configured Git remotes currently point to:

- `memo`: <https://github.com/LiezGoo/MemoSphere>

Confirm with the team which remote is the shared canonical repository before cloning or opening a PR. Repository access is managed by the hosting service; this README does not assert that all team members have access or have successfully pushed.

Beginner workflow (replace `<repository-url>` with the confirmed shared URL and `<feature-name>` with a short task name):

```bash
# Clone the shared repository
git clone <repository-url>

# Navigate to the project directory
cd MemoSphere

# Switch to develop and get the latest shared changes
git checkout develop
git pull origin develop

# Create a separate branch for your task
git checkout -b feature/<feature-name>

# After editing, stage and commit your changes
git add .
git commit -m "feat: describe your changes"

# Push the branch (use the remote confirmed by the team)
git push -u origin feature/<feature-name>
```

If the team designates `memo` as the shared remote, use `memo` instead of `origin` in pull and push commands. To synchronize an in-progress branch with new work on `develop`, first commit or safely stash your own changes, then run:

```bash
git fetch origin
git checkout develop
git pull origin develop
git checkout feature/<feature-name>
git merge develop
```

Resolve conflicts by discussing overlapping changes with the relevant contributor, editing the affected files to keep the intended combined behavior, and checking `git status` and the diff. Do not discard another person's changes just to make a conflict disappear. After resolving, stage the files and complete the merge commit if Git requests one; rerun the relevant checks and push the updated branch.

Open a PR on the confirmed hosting repository with `develop` as the base and your task branch as the compare branch. Describe the change, link the assigned task when available, and summarize checks performed. Review the full diff and CI results; request or provide review, address comments, and merge only when approved and tested. The project does not currently document a hosting-side PR policy or required reviewer count, so confirm those details with the team.

## Contribution guidelines

All five team members are expected to:

1. Work on assigned tasks in separate branches and follow the branching strategy above.
2. Use the agreed commit message format and keep changes focused.
3. Test changes before submitting a PR. Relevant local checks include `npm run typecheck`, `npm run lint`, and `npm run test`; explain any checks that could not be run.
4. Review changes before merging into shared branches, including the diff and relevant CI results.
5. Keep documentation and this repository map current when functionality, setup, or structure changes.
6. Never commit `.env` files, credentials, passwords, API keys, or real personal diary data.

## Git setup notes

Git is required for the collaboration workflow. The application prerequisites are Node.js, npm, and MySQL as described above. The repository does not pin Node.js/npm versions; the team should confirm a supported baseline. Branches `develop` and `main` are described as the team's intended workflow; verify they exist on the canonical remote before relying on them.

## Team TODO

- Confirm and document supported Node.js/npm versions.
- Confirm production hosting platforms, deployment branches, build commands, and required environment configuration.
- Add a generated API specification if clients need a stable contract.
- Confirm provider-console setup details and operational limits against current provider accounts.
- Add maintained product screenshots to `docs/screenshots/` when approved; see [`docs/screenshots/README.md`](docs/screenshots/README.md).
