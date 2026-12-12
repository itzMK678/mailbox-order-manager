# CLAUDE.md — Mailbox Order Manager

## Overview
Internal system for ordering pre-warmed Google Workspace / Microsoft 365 mailboxes. Two roles: CUSTOMER (own orders) and ADMIN (all orders, retry failed). Providers are **mocked**; no real accounts, passwords or credentials exist.

## Stack
Next.js 15 (App Router) · TypeScript strict · Tailwind 3 · Lucide · Zod · PostgreSQL 16 · Prisma 6 · bcryptjs · Vitest · tsx worker · Docker Compose (Postgres only).

## Architecture rules
- Route handlers (`src/app/api/**`): HTTP only — authenticate, authorize, parse with Zod, call a service, format the response envelope. **No business logic.**
- Services (`src/services`): orchestrate business operations and transactions.
- Repositories (`src/repositories`): the only place that talks to Prisma for domain data.
- State machine (`src/state-machine`): the **only** code allowed to change `Order.status`. It writes the audit log in the same transaction. Never update order status elsewhere.
- Providers (`src/providers`): Strategy pattern behind `MailboxProvider`; the worker never contains Google/Microsoft specifics.
- Worker (`src/worker`): separate process (`npm run worker`), claims orders with `FOR UPDATE SKIP LOCKED`, never holds a DB transaction across a provider call.
- React components: presentation only, no business rules.

## Conventions
- Strict TS, no `any` (ESLint enforces). Prefer `unknown` + narrowing. Path alias `@/` -> `src/`.
- API envelope: `{ success, data, message }` / `{ success:false, error:{code,message} }`. Throw `AppError` subclasses; map them in one place.
- Server-side authorization on every endpoint. Never trust frontend role checks. Customers get 404 for orders they do not own.

## Database
- Prisma migrations only (`npm run db:migrate`); never edit applied migrations.
- Idempotency and mailbox uniqueness are enforced by unique constraints, not application checks.
- Raw SQL only where needed (worker claim), parameterized via `$queryRaw` tagged templates.

## Security
- bcrypt password hashes; sessions are random tokens stored hashed (SHA-256) in DB, sent in HTTP-only, SameSite=Lax cookies (`Secure` in production).
- Never log or return `passwordHash`, tokens or `.env` values.

## Testing / workflow
- Inspect existing code before editing. Keep changes small.
- After meaningful changes run: `npm run typecheck && npm run lint && npm test && npm run test:integration`.
- Integration tests use `TEST_DATABASE_URL` (never the dev DB).
