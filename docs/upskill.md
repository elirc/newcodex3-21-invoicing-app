# Invoicing App Upskill Lab

This guide turns the invoicing app into a training lab for money handling, status workflows, PDF generation, email delivery, recurring jobs, and interview answers about billing systems. It is written for a junior engineer working toward mid-level ownership.

## Before You Start: This Repo Is Not Runnable On Its Own

This repo is a standalone copy of `apps/21-invoicing-app` from the parent monorepo [elirc/newcodex3](https://github.com/elirc/newcodex3). Three things it depends on live only in that parent repo:

- `@learning/shared` (imported by the routes, services, and `money.ts`) is `packages/shared` in newcodex3. It provides `requireAuth`, `asyncRoute`, `errorHandler`, and the `ConflictError` / `NotFoundError` / `ValidationError` classes.
- [server/tsconfig.json](../server/tsconfig.json) extends `../../../tsconfig.base.json`, which only resolves inside the monorepo.
- The `-w` workspace commands need the monorepo root `package.json`.

The server also expects PostgreSQL (`DATABASE_URL`), Redis for BullMQ, and a Resend key. There are no tests and no migrations. Treat it as code to read: every exercise below is checkable by reading, `grep`, or a one-line `node -e`, with nothing installed.

**Inferred commands (not run; only work from the newcodex3 root):** from [server/package.json](../server/package.json) and [client/package.json](../client/package.json).

| Goal | Command |
| --- | --- |
| Install all workspaces | `npm install` |
| Run API (port 4021 by default) | `npm run dev -w @learning/invoicing-app-server` |
| Run UI | `npm run dev -w @learning/invoicing-app-client` |
| Seed (needs `DATABASE_URL` and migrations) | `npm run seed -w @learning/invoicing-app-server` |
| Typecheck | `npm run typecheck -w @learning/invoicing-app-server` |

First files to open:

1. [schema.prisma](../server/prisma/schema.prisma#L10-L117) - invoices, line items, tax rules, recurring rules, email deliveries.
2. [money.ts](../server/src/invoices/money.ts#L16-L38) - integer cents and basis-point tax math.
3. [status.ts](../server/src/invoices/status.ts#L6-L23) - invoice lifecycle state machine.
4. [invoices/service.ts](../server/src/invoices/service.ts) - creation, transitions, public lookup, overdue sweep, recurring clone.
5. [invoices/routes.ts](../server/src/invoices/routes.ts#L10-L61) - zod schemas and the six invoice endpoints.
6. [index.ts](../server/src/index.ts#L13-L16) - the demo "auth" middleware (read this early).
7. [pdf/render.ts](../server/src/pdf/render.ts#L15-L41) - pdfkit rendering.
8. [email/service.ts](../server/src/email/service.ts#L7-L39) - payment-link email with a delivery record.
9. [jobs/recurring.ts](../server/src/jobs/recurring.ts) - BullMQ recurring and overdue sweeps.
10. [App.tsx](../client/src/App.tsx) - invoice editor mock (local state only, no API calls).

Shared helpers referenced below are in the parent repo: [rbac.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/rbac.ts), [http.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/http.ts), [errors.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/errors.ts).

## System Map

```text
client/App.tsx                 (mock: local useState, no fetch)

server/src/index.ts            helmet, cors, json, header-based demo user, routes, errorHandler
  -> clients/routes.ts         list/create clients (Prisma called directly from the route)
  -> invoices/routes.ts        zod + requireAuth
    -> invoices/service.ts     owner filters, $transaction, Prisma
      -> invoices/money.ts     pure integer math
      -> invoices/status.ts    pure transition table
    -> pdf/render.ts, email/service.ts

server/src/jobs/recurring.ts   BullMQ queue + worker (defined, never started by index.ts)
```

| Layer | Owns | Anchors | Must not own |
| --- | --- | --- | --- |
| UI | Editing quantities, showing totals | [App.tsx](../client/src/App.tsx#L15-L20) | Authoritative totals |
| Routes | HTTP shape, zod validation | [invoices/routes.ts](../server/src/invoices/routes.ts#L10-L26), [clients/routes.ts](../server/src/clients/routes.ts#L9-L14) | Money invariants |
| Money utility | Integer math, basis points, formatting | [money.ts](../server/src/invoices/money.ts#L16-L38) | Database writes |
| Status machine | Legal transitions and roles | [status.ts](../server/src/invoices/status.ts#L6-L23) | PDF/email side effects |
| Service | Ownership, totals, persistence | [service.ts](../server/src/invoices/service.ts#L9-L141) | JSX or provider internals |
| Integrations | PDF, email, jobs | [render.ts](../server/src/pdf/render.ts), [email/service.ts](../server/src/email/service.ts), [recurring.ts](../server/src/jobs/recurring.ts) | Core invoice math |

## Domain Glossary

| Term | Meaning | Where |
| --- | --- | --- |
| Client | Customer receiving invoices; owns a `taxRegion` | [schema.prisma](../server/prisma/schema.prisma#L34-L47) |
| Tax rule | One rate per region, in basis points | [schema.prisma](../server/prisma/schema.prisma#L49-L56) |
| Basis points | Integer rate where 875 = 8.75% | [money.ts](../server/src/invoices/money.ts#L27) |
| Line item | Description, integer quantity, integer unit cents, `taxable` flag | [schema.prisma](../server/prisma/schema.prisma#L83-L92) |
| Payment token | 32 random bytes (base64url) created on `send`, used for public lookup | [service.ts](../server/src/invoices/service.ts#L49), [service.ts](../server/src/invoices/service.ts#L73-L80) |
| Recurring rule | One per template invoice; cadence + `nextRunAt` | [schema.prisma](../server/prisma/schema.prisma#L94-L103) |
| Email delivery | `PENDING` row written before the provider call, then `SENT` or `FAILED` | [schema.prisma](../server/prisma/schema.prisma#L105-L117) |

## Key Flows

### Flow: Create Draft Invoice

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Validate | Route | [invoices/routes.ts](../server/src/invoices/routes.ts#L28-L36) | zod: integer positive quantity, integer non-negative cents, at least 1 line, ISO datetime due date | A zod failure is not an `AppError`, so the shared `errorHandler` answers 500, not 400 |
| Ownership | Service | [service.ts](../server/src/invoices/service.ts#L16-L17) | Client must match `id` and `ownerId` | IDOR if the owner filter is removed |
| Tax lookup | Service | [service.ts](../server/src/invoices/service.ts#L19-L20) | Rate from the client's region; **0 if no rule exists** | Silent zero tax for an unknown region |
| Money math | Utility | [money.ts](../server/src/invoices/money.ts#L22-L34) | Subtotal of all lines, tax on taxable lines only, rounded once | |
| Number | Service | [service.ts](../server/src/invoices/service.ts#L21) | `INV-<year>-<random 10000..99998>` | Collision hits `number @unique` and becomes a Prisma error, which the shared handler answers as 500 |
| Persist | Prisma | [service.ts](../server/src/invoices/service.ts#L23-L40) | One nested create for invoice, lines, optional recurring rule | |

### Flow: Status Transition (send, markPaid, markOverdue, void, reopenDraft)

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Route | Route | [invoices/routes.ts](../server/src/invoices/routes.ts#L57-L61) | Action comes from the URL and is checked with `z.enum` | Unknown action = zod error = 500 |
| Load | Service | [service.ts](../server/src/invoices/service.ts#L44-L46) | Owner-filtered read inside `$transaction` | No version check between read and write |
| Policy | Domain | [status.ts](../server/src/invoices/status.ts#L14-L23) | Rejects wrong from-state, then wrong role | Both throw `ConflictError` = HTTP 409, even for a role problem |
| Write | Service | [service.ts](../server/src/invoices/service.ts#L49-L60) | `send` mints a new token and `sentAt`; `markPaid` sets `paidAt` | `send` does not send email; that is a separate endpoint |

### Flow: Public Payment Lookup

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Route | Route | [invoices/routes.ts](../server/src/invoices/routes.ts#L38-L40) | No auth | Token is the only secret |
| Lookup | Service | [service.ts](../server/src/invoices/service.ts#L73-L80) | 404 for missing, `DRAFT`, or `VOID` | Returns the whole invoice row plus full `client` (including `ownerId`, billing address). Decide what a payer actually needs |

### Flow: Email And PDF

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Email | Integration | [email/service.ts](../server/src/email/service.ts#L7-L39) | Requires a `paymentToken`, writes `PENDING`, calls Resend, marks `SENT` or `FAILED` | No retry. `result.error` is never inspected, so a non-throwing provider error is still recorded as `SENT` |
| PDF | Integration | [render.ts](../server/src/pdf/render.ts#L15-L41) | Builds a Buffer from stored totals via `formatCents` | Renders the current row, not a snapshot taken at send time |

### Flow: Recurring And Overdue Jobs

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Schedule | BullMQ | [recurring.ts](../server/src/jobs/recurring.ts#L10-L13) | Hourly recurring sweep, daily overdue sweep, stable `jobId`s | Nothing calls `scheduleRecurringSweep` or `startInvoiceWorker`; [index.ts](../server/src/index.ts) never imports this file |
| Overdue | Service | [service.ts](../server/src/invoices/service.ts#L82-L87) | `updateMany` `SENT` and past due to `OVERDUE` | Writes status directly, bypassing `status.ts` and its role checks |
| Clone | Service | [service.ts](../server/src/invoices/service.ts#L89-L132) | Copies lines **and the template's stored totals**, due date = `nextRunAt` + 14 days, advances `nextRunAt` | Tax rate changes are not picked up. The clone does not re-check `nextRunAt <= now`, so two overlapping sweeps can double-bill |
| Advance | Service | [service.ts](../server/src/invoices/service.ts#L134-L141) | `setMonth` / `setDate` / `setFullYear` | JS month overflow: Jan 31 + 1 month = Mar 3 |

## Stack Mastery

**Money handling:** [money.ts](../server/src/invoices/money.ts) is the interview centerpiece. Junior: "use cents." Mid-level: "integer cents plus basis points, validate inputs, round once per invoice." Senior: currency precision, jurisdiction rules, refunds, auditability. Note that validation exists twice (zod in the route and `Number.isInteger` guards in `lineAmountCents`); the second copy protects the job path, which never goes through zod.

**State machines:** [status.ts](../server/src/invoices/status.ts#L6-L12) has 5 actions. `member` can send, mark paid, mark overdue; only `admin` can void or reopen. `PAID` is terminal: no action lists it in `from`.

**Demo identity:** [index.ts](../server/src/index.ts#L13-L16) assigns a user to every request from `x-user-id` (default `owner-1`) and grants `admin` if `x-admin` is present with any value. So `requireAuth` never rejects, and anyone can act as any owner by setting a header. This is a scaffold seam, not auth.

**Server-rendered PDFs:** [render.ts](../server/src/pdf/render.ts) collects pdfkit `data` chunks into a Promise. Senior answer covers snapshotting, storage, and render tests.

## Exercises

Each exercise has a **Check** you can run against the code as it is.

1. **Reproduce the seed totals.** Goal: show the seeded invoice's stored totals come from `calculateInvoiceTotals` at 875 bps.
   **Check:** `node -e 'const a=l=>l.quantity*l.unitAmountCents;const t=(ls,b)=>{const s=ls.reduce((x,l)=>x+a(l),0);const tx=Math.round(ls.filter(l=>l.taxable).reduce((x,l)=>x+a(l),0)*b/10000);return {subtotalCents:s,taxCents:tx,totalCents:s+tx}};console.log(t([{quantity:1,unitAmountCents:150000,taxable:true},{quantity:2,unitAmountCents:50000,taxable:true}],875))'` prints `{ subtotalCents: 250000, taxCents: 21875, totalCents: 271875 }`, matching [seed.ts](../server/prisma/seed.ts#L39-L41). The function body is copied from [money.ts](../server/src/invoices/money.ts#L22-L34).

2. **Non-taxable lines.** Goal: predict totals for a taxable 999-cent line plus a non-taxable 500-cent line at 875 bps.
   **Check:** same function with `[{quantity:1,unitAmountCents:999,taxable:true},{quantity:1,unitAmountCents:500,taxable:false}]` prints `{ subtotalCents: 1499, taxCents: 87, totalCents: 1586 }` (999 x 0.0875 = 87.41).

3. **Map the state machine.** Goal: draw every transition with its roles and find the terminal state.
   **Check:** `grep -c "from: \[" server/src/invoices/status.ts` prints `5`. Your diagram has 5 arrows, and no arrow leaves `PAID`.

4. **Find the status write that skips the machine.** Goal: locate code that changes `status` without `nextInvoiceStatus`.
   **Check:** `grep -n 'status: "OVERDUE"' server/src/invoices/service.ts` prints line 85, inside `markOverdueInvoices`. Explain why the review kata "block direct status writes" applies to this repo's own job.

5. **Month overflow.** Goal: predict `advance(2026-01-31, MONTHLY)`.
   **Check:** `node -e 'const d=new Date(Date.UTC(2026,0,31));d.setMonth(d.getMonth()+1);console.log(d.toISOString())'` prints `2026-03-03T00:00:00.000Z`. (The service uses local time; the effect is the same.) Propose a clamp-to-month-end rule.

6. **Prove the jobs are dead code.** Goal: confirm whether anything starts the worker.
   **Check:** `grep -rn "startInvoiceWorker\|scheduleRecurringSweep" server/src` prints only the two definitions in `jobs/recurring.ts`.

7. **UI vs server parity.** Goal: list where the mock UI disagrees with the server.
   **Check:** in [App.tsx](../client/src/App.tsx): tax is a float multiply `subtotalCents * 0.0875` on every line (L19), the `Status` type has 4 values with no `VOID` (L3), and "Mark paid" is enabled while `DRAFT` (L56) although `markPaid` only allows `SENT`/`OVERDUE`. `grep -c "<button" client/src/App.tsx` prints `2`.

8. **Why integers.** Goal: explain the classic float failure.
   **Check:** `node -e 'console.log(0.1+0.2)'` prints `0.30000000000000004`.

## Code Reading Gym

1. Annotate [money.ts](../server/src/invoices/money.ts#L16-L34): inputs, output, invariants, where rounding happens (once, on the taxable sum).
2. Annotate [service.ts](../server/src/invoices/service.ts#L43-L62): owner filter, transaction boundary, token minting.
3. Annotate [email/service.ts](../server/src/email/service.ts#L12-L38): what the delivery row tells an operator after a crash between the `create` and the provider call.
4. Annotate [service.ts](../server/src/invoices/service.ts#L89-L132): what makes a clone idempotent, and what is missing.

Fake-code contrast:

```ts
// Illustrative fake code: not from this repo.
const total = req.body.lines.reduce((sum, line) => sum + line.quantity * line.price, 0);
```

Better shape: accept integer cents, compute totals in [money.ts](../server/src/invoices/money.ts), persist trusted totals through [createInvoice](../server/src/invoices/service.ts#L9-L41).

## Quality Engineering

No tests exist (the `test` script points at vitest, but there are no test files). Proposed starting points, easiest first:

- Unit: `calculateInvoiceTotals` taxable/non-taxable, and the `ValidationError` cases in `lineAmountCents`.
- Unit: every `nextInvoiceStatus` transition, wrong state, wrong role.
- Service: `createInvoice` with another owner's `clientId` returns 404.
- Service: `cloneRecurringInvoice` advances `nextRunAt` by the cadence.
- Smoke: `renderInvoicePdf` returns a non-empty Buffer.

Debug scenarios:

1. Total off by one cent: compare server rounding (once, on the taxable sum) with the UI (float multiply).
2. Payment link 404: check status is not `DRAFT`/`VOID` and that `send` ran (it regenerates the token each time).
3. Recurring invoices duplicate: overlapping sweeps plus no `nextRunAt` re-check inside the clone transaction.
4. Delivery marked `SENT` but nothing arrived: `result.error` is ignored in [email/service.ts](../server/src/email/service.ts#L29-L32).
5. Invoices never go overdue: the worker is never started.

Security checklist:

- Header-based demo identity in [index.ts](../server/src/index.ts#L13-L16) must be replaced before any deployment.
- Owner filters protect create, read, transition, PDF, and email ([service.ts](../server/src/invoices/service.ts#L16), [L45](../server/src/invoices/service.ts#L45), [L65-L66](../server/src/invoices/service.ts#L65-L66)).
- Payment tokens are 32 random bytes; no expiry or revocation exists.
- The public endpoint over-shares the client record.
- `RESEND_API_KEY` falls back to a placeholder string ([email/service.ts](../server/src/email/service.ts#L5)).

## Contribution Practice

Good first tickets:

1. Add money unit tests for [money.ts](../server/src/invoices/money.ts).
2. Map `ZodError` to 400 in the parent [http.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/http.ts#L12-L23) (shared by every app).
3. Fix the UI: disable "Mark paid" in `DRAFT`, add `VOID`, compute tax in basis points.
4. Select only payer-facing fields in [getPublicInvoice](../server/src/invoices/service.ts#L73-L80).

Mid-level tickets:

1. Route the overdue sweep through the status machine (or document why it is exempt) and add an audit row.
2. Make `cloneRecurringInvoice` idempotent: re-check `nextRunAt` inside the transaction, or add a unique `(ruleId, periodStart)` key.
3. Recalculate clone totals from the current tax rule.
4. Replace random invoice numbers with a per-owner sequence.
5. Wire the worker into a separate process entry point.

Senior projects:

1. Multi-currency with per-currency precision.
2. Tax-rule versioning so historical invoices stay auditable.
3. Email outbox with retries and dead-letter status.
4. Payment provider webhooks, reconciliation, partial payments.

## Interview Prep From This App

- Why does [money.ts](../server/src/invoices/money.ts) use integers and basis points, and why round once instead of per line?
- What goes wrong if `formatCents` output is ever parsed back into a number?
- What belongs in React state in [App.tsx](../client/src/App.tsx), and what must come from the server?
- Design invoicing with recurring invoices. Junior: clients and invoices. Mid-level: cents, transitions, PDFs, emails. Senior: tax versioning, idempotent jobs, provider failures, audit, reconciliation.
- Review question: a PR sets `invoice.status = "PAID"` in an endpoint. What do you block, and where does this repo already do something similar?

## Risk Register

| Risk | Evidence | Impact | Confidence | Suggested fix |
| --- | --- | --- | --- | --- |
| Anyone can impersonate any owner | [index.ts](../server/src/index.ts#L13-L16) | Full data access | Confirmed by reading (scaffold) | Real auth |
| Recurring double-billing | [service.ts](../server/src/invoices/service.ts#L89-L132) | Duplicate invoices | Medium | Idempotency key per rule/period |
| Stale tax on clones | Clone copies stored totals | Wrong amounts | Confirmed by reading | Recalculate on clone |
| Overdue bypasses state machine | [service.ts](../server/src/invoices/service.ts#L82-L87) | No audit or role policy | Confirmed by reading | Shared transition path |
| Provider error recorded as sent | [email/service.ts](../server/src/email/service.ts#L29-L32) | Missed invoices | Medium | Check `result.error`, outbox with retries |
| Invoice number collision | Random 5-digit number per year | 500 on create | Medium | Per-owner sequence |
| Validation and role errors map to 500/409 | zod errors, `ConflictError` | Confusing API contract | Confirmed by reading | Map to 400/403 |

## Verification Notes

Re-verified against the code on 2026-10-06 by reading every file in this repo plus `packages/shared` in the parent newcodex3 repo. The exercise checks (grep counts and `node -e` runs) were executed. Nothing was installed, built, or run as a server. Tests do not exist, so testing sections are proposed strategy only.
