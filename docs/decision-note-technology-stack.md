<!-- Team: Liezel Anne Guim, Rechelle Casinto, Von Eiron Abion, Lorenz Felonia, Ivy Porcado -->
# MemoSphere technology stack decision note

## 1. Purpose

This note records the technologies currently used by MemoSphere and the proposed access-rule integration required by the CS 413 handout. Existing implementation details are marked **In use**; decisions that still need implementation are marked **Chosen** or **Planned**. Changes to these team decisions require agreement from all five members.

## 2. Decisions at a glance

| Concern | Choice | Status | Paradigm it serves |
| --- | --- | --- | --- |
| Object-oriented and functional application code | TypeScript on Node.js | In use | OOP and functional programming |
| Access-rule engine | SWI-Prolog 9.x through a Node child process | Chosen; integration pending | Declarative logic programming |
| Language model | Google Gemini via `@google/genai` | In use | Generative AI for language tasks |
| Ask Memo Q&A | Owner-scoped retrieval followed by a single Gemini prompt; access-aware tool loop remains planned | In use / Planned | Retrieval-augmented Q&A |
| User interface | Next.js 15 and React 19 with TypeScript | In use | Component-based UI |
| Database and ORM | MySQL and Prisma 6 | In use | Relational persistence and typed data access |

## 3. Why each choice fits its paradigm

### Language for object-oriented and functional parts

TypeScript is used in both the Express backend and Next.js frontend. Its types, classes, abstract classes, interfaces, and polymorphism can model OOP boundaries, while encapsulation keeps state behind module and class APIs. For functional pipelines, `readonly` types, pure functions, and `Object.freeze` can make transformations easier to reason about. TypeScript does not enforce immutability at runtime, so runtime data still needs validation and defensive handling.

### Prolog engine

The selected engine is SWI-Prolog 9.x, launched as a child process from Node.js; real Prolog is required by the course handout, and the current repository has no `.pl` rule files or SWI-Prolog integration yet. The planned rules use deny-by-default behavior, make an applicable deny override an allow, and express release dates declaratively. Tau Prolog was rejected because the handout calls for the real SWI-Prolog engine, and native bindings were rejected in favor of a process boundary that avoids adding native Node dependencies. The database will store policy facts, while Prolog will decide whether a requester may access an entry.

### Language model

The application uses Google Gemini through the `@google/genai` package on the backend; the model is configurable through `GEMINI_MODEL` and defaults to `gemini-3.1-flash-lite`. This provider is already integrated for chat and writing assistance, but a free tier and specific tool-calling support for the selected model/account must be confirmed before relying on them. Provider calls remain server-side, and access controls must filter forbidden entries in application code before any content is sent to a model.

### Scripting approach for Q&A

Ask Memo currently uses owner-scoped retrieval: the backend searches recent user questions for relevant personal sources, builds a context prompt, calls Gemini once, and returns citations for the retrieved sources. It is not currently a tool-calling loop and does not call Prolog for beneficiary access decisions. A future access-aware flow is **Planned**: ask the model, handle a requested tool, check the access gate, return only permitted entries, and then answer with citations by date or provide a neutral reply when access is denied or no relevant content is available.

### Framework for the user interface

The interface uses Next.js 15 with React 19 and TypeScript. The UI presents data and decisions returned by the backend; it must not determine access permissions. Authorization and any future Prolog decision stay on the server.

### Supporting services and hosting

The repository integrates Gemini, Groq Whisper transcription, Cloudinary uploads, Google Drive OAuth, and Resend/Brevo-compatible email configuration, and includes a GitHub Actions scheduled-job workflow. The configured database provider is MySQL; TiDB Cloud use is unconfirmed. No Vercel or Render deployment configuration was found, so hosting is **To confirm**. Do not commit provider keys; each member must use their own authorized credentials where applicable.

## 4. Development environment

| Tool | Version / requirement | Purpose |
| --- | --- | --- |
| Node.js | 22 LTS or newer; `.nvmrc` records 22 | Runs frontend, backend, and the access-rule check |
| npm | Bundled with Node.js; no minimum version is pinned | Installs workspace dependencies and runs scripts |
| SWI-Prolog | 9.x, 64-bit, executable available as `swipl` on `PATH` | Runs access rules |
| Git | Version not pinned; install a current version | Clone and collaborate on the repository |
| Visual Studio Code | Version not pinned; recommended editor | Edit TypeScript, Markdown, and Prolog files |
| MySQL | Compatible server and local database URL | Backend persistence |
| Browser | Current browser; microphone permission for voice transcription | Runs the app and voice features |

### Windows setup

1. Install Git, Visual Studio Code, Node.js 22 LTS or newer, and 64-bit SWI-Prolog 9.x. Add SWI-Prolog's `swipl.exe` directory to `PATH`, then open a new terminal.
2. Clone the repository and open its root directory in a terminal.
3. Install JavaScript workspace dependencies with `npm install`.
4. Configure a local MySQL database and copy the existing environment examples as needed. Keep credentials in ignored local `.env` files; never commit them. Provider credentials are optional for features that use those services.
5. Apply reviewed Prisma migrations and generate the Prisma client as described in the root README.
6. Start the backend and frontend in separate terminals with `npm run dev:backend` and `npm run dev:frontend`.
7. Verify Node.js and Prolog access-rule behavior with:

```powershell
node tech-check/check.mjs
```

## 5. Setup verification

Each member should run the check on their own machine and fill in their row. Dates use `YYYY-MM-DD`.

| Member | Role | Node version | SWI-Prolog version | Check result | Date |
| --- | --- | --- | --- | --- | --- |
| Liezel Anne Guim |  |  |  |  |  |
| Rechelle Casinto |  |  |  |  |  |
| Von Eiron Abion |  |  |  |  |  |
| Lorenz Felonia |  |  |  |  |  |
| Ivy Porcado |  |  |  |  |  |

## 6. Open decisions

- Confirm the canonical shared Git remote and whether the team will deploy to Vercel, Render, or another host.
- Confirm whether the production database will remain MySQL or use TiDB Cloud.
- Confirm each member's SWI-Prolog installation and that all machines use 64-bit SWI-Prolog 9.x.
- Confirm Gemini free-tier availability, quotas, and tool-calling support for the selected model/account.
- Confirm Google OAuth project configuration and add each member as a test user if required.
- Confirm Resend sender verification and whether the project should use Resend or Brevo.
- The root and workspace `.env.example` files already exist. Updating them was excluded by this task's create-new-files-only constraint; they do not yet enumerate every `process.env` name found in source.
- Current code still contains face-login environment settings even though face login was dropped; those settings are intentionally excluded from the dependency list and example configuration in this note.

## 7. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| `swipl` is missing from `PATH` or an old terminal does not see the updated path | Install 64-bit SWI-Prolog 9.x, add its executable directory to `PATH`, open a new terminal, and rerun the machine check. |
| Node versions differ across members | Use Node.js 22 LTS or newer, follow `.nvmrc`, and record each member's actual version in Section 5. |
| Free-tier AI or provider quotas change or are exceeded | Keep providers optional, handle unavailable responses, monitor each provider's current quota, and confirm account limits before a demo. |
| Keys are committed accidentally | Keep `.env` and `.env.local` ignored, use empty values in examples, review `git status` and diffs before committing, and rotate any exposed key immediately. |
| Google OAuth blocks a teammate | Configure the OAuth consent screen and add team accounts as test users where the project is in testing mode. |
| Resend rejects unverified senders or test recipients | Confirm the sender domain/address and test-recipient limits; use the existing log mail mode during local development. |

## 8. Acceptance criteria check

| Criterion | Evidence |
| --- | --- |
| Decision note lists each technology and why it fits its paradigm | Sections 2 and 3 |
| A small program calls a Prolog rule from the main language | `tech-check/check.mjs` and `backend/src/access/`; run locally after SWI-Prolog installation |
| Dependencies are listed in a repository file | `DEPENDENCIES.md` |
| Decision note is linked in Kaneo | Pending: task owner will add the link to Kaneo |

