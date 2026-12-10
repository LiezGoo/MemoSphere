<!-- Team: Liezel Anne Guim, Rechelle Casinto, Von Eiron Abion, Lorenz Felonia, Ivy Porcado -->
# MemoSphere dependencies and development tools

## System tools

| Tool | Requirement | Status / use |
| --- | --- | --- |
| Node.js | 22 LTS or newer | Required; `.nvmrc` records 22. |
| npm | Bundled with Node.js | Required for workspace install and scripts. |
| SWI-Prolog | 9.x, 64-bit, `swipl` on `PATH` | Required for the planned Prolog access integration and machine check. |
| Git | Current version | Required for repository collaboration. |
| Visual Studio Code | Current version | Recommended editor; not required by the application. |
| MySQL | Prisma-compatible server | Required for backend database features. TiDB Cloud use is unconfirmed. |
| Browser and microphone | Current browser; microphone permission as needed | Browser UI and optional voice transcription. |

## Services and keys

Create and configure personal/team-authorized credentials in the relevant provider console. Never commit credentials or put real keys in example files.

| Service | Configuration name(s) | Status |
| --- | --- | --- |
| Google Gemini | `GEMINI_API_KEY`, `GEMINI_MODEL` | In use for backend AI features. |
| Groq Whisper | `GROQ_API_KEY`, `GROQ_STT_MODEL` | In use for backend transcription. |
| Cloudinary | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | In use for signed photo uploads. |
| Google Cloud OAuth / Drive | `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | In use for browser OAuth; add each teammate as a test user when the consent screen is in testing mode. |
| Gmail SMTP | `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `APP_URL` | Nodemailer-backed mail delivery; requires Gmail 2-Step Verification and an App Password. |
| Brevo | `BREVO_API_KEY`, `MAIL_FROM_EMAIL`, `MAIL_FROM_NAME` | Compatibility supported in code; team provider choice needs confirmation. |
| GitHub Actions | `CRON_SECRET`, `BACKEND_URL` (repository secrets) | Scheduled workflow exists; deployment endpoint setup needs confirmation. |
| TiDB Cloud | `DATABASE_URL` if selected | To confirm; repository schema currently targets MySQL. |
| Vercel / Render | Hosting environment variables | To confirm; no deployment configuration found in the repository. |

Optional provider keys should remain empty locally unless a member is authorized and needs that feature. `MAIL_MODE=log` is the local default in the existing example configuration.

## Packages

JavaScript packages are managed by npm workspaces and the lockfile. See [`backend/package.json`](backend/package.json), [`frontend/package.json`](frontend/package.json), and the root [`package-lock.json`](package-lock.json). This task adds no npm packages.

## Environment variable inventory

Names referenced by backend source: `NODE_ENV`, `BACKEND_PORT`, `PORT`, `FRONTEND_URL`, `APP_URL`, `APP_BASE_URL`, `DATABASE_URL`, `LOCAL_DATABASE_URL`, `AUTH_COOKIE_SAMESITE`, `TRANSCRIPTION_MAX_FILE_SIZE_MB`, `TRANSCRIPTION_MAX_DURATION_SECONDS`, `GROQ_API_KEY`, `GROQ_STT_MODEL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `MAIL_PROVIDER`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `BREVO_API_KEY`, `MAIL_FROM_EMAIL`, `MAIL_FROM_NAME`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_MODE`, `CRON_SECRET`, `AI_MODEL_ID`, and `AI_PROVIDER_API_KEY` (legacy configuration references).

Names referenced by frontend source: `NODE_ENV`, `BACKEND_URL`, `NEXT_PUBLIC_API_BASE_URL`, and `NEXT_PUBLIC_GOOGLE_CLIENT_ID`. Frontend navigation-check script settings are `MEMOSPHERE_BASE_URL`, `MEMOSPHERE_AUTH_COOKIE`, and `CHROME_PATH`.

Root and backend `.env.example` files include placeholder Gmail and app URL settings. The repository `.gitignore` excludes `.env`, `.env.local`, and other `.env.*` files while allowing `.env.example`; inspect changes before committing to ensure no actual credentials are staged.

## Verify a machine

Run this from the repository root after installing Node.js and SWI-Prolog:

```sh
node tech-check/check.mjs
```

The check verifies Node.js 22+, SWI-Prolog 9.x, and a line-based Node-to-Prolog access-rule protocol using fictional data. It exits with status 1 if a prerequisite or expected policy result fails.

