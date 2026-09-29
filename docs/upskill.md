# Invoicing App Upskill Lab

This guide turns the invoicing app into a training lab for money handling, status workflows, PDF generation, email delivery, recurring jobs, and full-stack interview answers about billing systems.

## Fast Track

**Inferred commands:** from [server/package.json](../server/package.json) and [client/package.json](../client/package.json).

| Goal | Command | Status |
| --- | --- | --- |
| Install | `npm install` from repo root | Inferred, not run |
| Run API | `npm run dev -w @learning/invoicing-app-server` | Inferred, not run |
| Run UI | `npm run dev -w @learning/invoicing-app-client` | Inferred, not run |
| Seed | `npm run seed -w @learning/invoicing-app-server` | Inferred, not run |
| Typecheck | `npm run typecheck -w @learning/invoicing-app-server` | Inferred, not run |

First files to open:

1. [schema.prisma](../server/prisma/schema.prisma) - clients, invoices, tax rules, recurring rules, email delivery.
2. [money.ts](../server/src/invoices/money.ts) - integer cents and basis-point tax math.
3. [status.ts](../server/src/invoices/status.ts) - invoice lifecycle state machine.
4. [service.ts](../server/src/invoices/service.ts) - invoice creation, transitions, public payment lookup, recurring clone.
5. [render.ts](../server/src/pdf/render.ts) - server-side PDF rendering.
6. [email/service.ts](../server/src/email/service.ts) - public payment link email delivery.
7. [recurring.ts](../server/src/jobs/recurring.ts) - BullMQ recurring and overdue sweeps.
8. [App.tsx](../client/src/App.tsx) - invoice editing UI.

Fast win: add a discount line type on paper, then explain why it must be represented in integer cents in [money.ts](../server/src/invoices/money.ts), not as a floating percent in the UI.

## System Map

```text
React invoice editor
  -> invoice routes
    -> invoice service
      -> money utility + status machine
        -> Prisma invoice tables
          -> PDF renderer / email sender / BullMQ jobs
```

| Layer | Owns | Anchors | Must not own |
| --- | --- | --- | --- |
| UI | Editing quantities and displaying totals | [App.tsx](../client/src/App.tsx) | Authoritative totals |
| Routes | HTTP validation and auth | [invoices/routes.ts](../server/src/invoices/routes.ts), [clients/routes.ts](../server/src/clients/routes.ts) | Money invariants |
| Money utility | Integer math and tax basis points | [money.ts](../server/src/invoices/money.ts) | Database writes |
| Status machine | Legal lifecycle transitions | [status.ts](../server/src/invoices/status.ts) | PDF/email side effects |
| Service | Business rules and persistence | [service.ts](../server/src/invoices/service.ts) | JSX or provider internals |
| Integrations | PDF, email, jobs | [render.ts](../server/src/pdf/render.ts), [email/service.ts](../server/src/email/service.ts), [recurring.ts](../server/src/jobs/recurring.ts) | Core invoice math |

## Domain Glossary

| Term | Meaning | Where |
| --- | --- | --- |
| Client | Customer receiving invoices | [schema.prisma](../server/prisma/schema.prisma) |
| Line item | Billable description, quantity, unit amount | [schema.prisma](../server/prisma/schema.prisma), [money.ts](../server/src/invoices/money.ts) |
| Basis points | Integer tax rate where 875 = 8.75% | [money.ts](../server/src/invoices/money.ts) |
| Payment token | Public lookup token for sent invoices | [service.ts](../server/src/invoices/service.ts) |
| Recurring rule | Schedule that clones an invoice | [schema.prisma](../server/prisma/schema.prisma), [recurring.ts](../server/src/jobs/recurring.ts) |

## Key Flows

### Flow: Create Draft Invoice

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Validate shape | Route | [invoices/routes.ts](../server/src/invoices/routes.ts) | Parses client, due date, line items | Route schema and service contract can drift |
| Client ownership | Service | [service.ts](../server/src/invoices/service.ts) | Finds client by id and owner id | IDOR if owner filter is removed |
| Money math | Utility | [money.ts](../server/src/invoices/money.ts) | Calculates subtotal/tax/total in cents | Float rounding bugs if bypassed |
| Persist | Prisma | [schema.prisma](../server/prisma/schema.prisma) | Creates invoice and line items | Invoice number collisions possible |

**Drill:** Add a non-taxable line item and predict subtotal, taxable amount, tax, total.

### Flow: Send Invoice With Public Payment Link

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Transition | Service | [service.ts](../server/src/invoices/service.ts) | `DRAFT` becomes `SENT` and creates token | Token must not be guessable |
| Status policy | Domain | [status.ts](../server/src/invoices/status.ts) | Enforces allowed from-state and role | Direct status writes bypass policy |
| Email | Integration | [email/service.ts](../server/src/email/service.ts) | Sends link based on `paymentToken` | Provider failure and retry behavior |
| Public lookup | Service | [service.ts](../server/src/invoices/service.ts) | Hides draft/void invoices | Public data leak if filter removed |

### Flow: Render PDF

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Authorization | Route/service | [invoices/routes.ts](../server/src/invoices/routes.ts), [service.ts](../server/src/invoices/service.ts) | Owner must load invoice first | Public PDF needs separate policy |
| Render | PDF | [render.ts](../server/src/pdf/render.ts) | Builds PDF buffer server-side | Long invoices need pagination/layout tests |
| Money display | Utility | [money.ts](../server/src/invoices/money.ts) | Formats cents for display | Formatting must not become source of truth |

### Flow: Recurring Invoice Job

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Schedule | BullMQ | [recurring.ts](../server/src/jobs/recurring.ts) | Adds recurring and overdue sweeps | Duplicate job ids must stay stable |
| Sweep | Worker | [recurring.ts](../server/src/jobs/recurring.ts) | Finds active rules due now | Long batches need paging |
| Clone | Service | [service.ts](../server/src/invoices/service.ts) | Copies line items and advances next run | Must avoid duplicate generation |

## Stack Mastery

**Money handling:** [money.ts](../server/src/invoices/money.ts) is the interview centerpiece. Junior answer: "Use cents." Mid-level answer: "Use integer cents plus basis points, validate inputs, round once." Senior answer: "Define currency precision, tax jurisdiction, auditability, refunds, and migration risk."

**State machines:** [status.ts](../server/src/invoices/status.ts) makes status transitions explicit. Explain why `PAID -> DRAFT` should not be a casual update.

**Server-rendered PDFs:** [render.ts](../server/src/pdf/render.ts) centralizes document generation. Senior answer includes snapshot/render testing and accessibility/storage tradeoffs.

**Cron/BullMQ jobs:** [recurring.ts](../server/src/jobs/recurring.ts) demonstrates background work. Pitfall: recurring jobs must be idempotent.

## Pattern Cards

### Pattern: Integer Money

**Problem:** Floating-point math loses cents.
**Real example:** [money.ts](../server/src/invoices/money.ts).
**Second example:** schema stores `subtotalCents`, `taxCents`, `totalCents`.
**Failure modes:** accepting float dollars from clients, rounding per-line unexpectedly.
**Drill:** Explain why `0.1 + 0.2` belongs in an interview answer about billing.

### Pattern: Status Transition Table

**Problem:** Prevent illegal invoice lifecycle changes.
**Real example:** [status.ts](../server/src/invoices/status.ts).
**Second example:** [service.ts](../server/src/invoices/service.ts) calls it before update.
**Failure modes:** updating status directly from routes or jobs.

### Pattern: Public Token Boundary

**Problem:** Let customers view/pay without accounts.
**Real example:** payment token creation and lookup in [service.ts](../server/src/invoices/service.ts).
**Failure modes:** predictable token, exposing drafts, no expiration policy.

### Pattern: Job Delegates To Service

**Problem:** Keep background workers from duplicating business logic.
**Real example:** [recurring.ts](../server/src/jobs/recurring.ts) calls [service.ts](../server/src/invoices/service.ts).
**Failure modes:** job code updates totals/status differently than API code.

## Code Reading Gym

Annotation drills:

1. Annotate [money.ts](../server/src/invoices/money.ts): inputs, output, invariants, rounding.
2. Annotate [status.ts](../server/src/invoices/status.ts): legal transitions and role checks.
3. Annotate [service.ts](../server/src/invoices/service.ts): owner checks and transaction boundaries.
4. Annotate [email/service.ts](../server/src/email/service.ts): provider failure handling.
5. Annotate [recurring.ts](../server/src/jobs/recurring.ts): repeat schedule and idempotency assumptions.

Fake-code contrast:

```ts
// Illustrative fake code: not from this repo.
const total = req.body.lines.reduce((sum, line) => sum + line.quantity * line.price, 0);
```

Better shape: accept integer cents and calculate totals in [money.ts](../server/src/invoices/money.ts), then persist trusted totals through [service.ts](../server/src/invoices/service.ts).

Review kata: a PR adds `invoice.status = "PAID"` directly in an endpoint. Blocking finding: it bypasses [status.ts](../server/src/invoices/status.ts).

## Quality Engineering

Testing recipes:

- Unit test taxable and non-taxable totals in [money.ts](../server/src/invoices/money.ts).
- Unit test rejected illegal transitions in [status.ts](../server/src/invoices/status.ts).
- Service test owner cannot create invoice for another user's client in [service.ts](../server/src/invoices/service.ts).
- PDF smoke test verifies a non-empty buffer from [render.ts](../server/src/pdf/render.ts).
- Job test verifies `cloneRecurringInvoice` advances `nextRunAt`.

Debug scenarios:

1. Invoice total is off by one cent: inspect rounding in [money.ts](../server/src/invoices/money.ts).
2. Customer sees "not found" payment link: inspect status/token in [service.ts](../server/src/invoices/service.ts).
3. Recurring invoices duplicate: inspect job id and rule advancement in [recurring.ts](../server/src/jobs/recurring.ts).
4. Email sends but status remains pending: inspect provider result handling in [email/service.ts](../server/src/email/service.ts).
5. PDF misses a line item: inspect render loop in [render.ts](../server/src/pdf/render.ts).

Security checklist:

- Owner filters must protect client and invoice access.
- Public payment tokens must be high entropy.
- Never trust client totals.
- Email HTML should avoid unsanitized client-provided content.
- Admin-only void/reopen transitions should remain role-gated.
- Public invoice endpoint must not expose draft or void invoices.

## Contribution Practice

Good first tickets:

1. Add invoice status badge colors in the UI. Anchor: [App.tsx](../client/src/App.tsx).
2. Add money unit tests. Anchor: [money.ts](../server/src/invoices/money.ts).
3. Add `VOID` UI action for admins. Anchor: [status.ts](../server/src/invoices/status.ts).
4. Add PDF footer with payment URL. Anchor: [render.ts](../server/src/pdf/render.ts).
5. Add overdue count to dashboard. Anchor: [service.ts](../server/src/invoices/service.ts).

Mid-level tickets:

1. Add invoice payment provider webhook and idempotency table.
2. Add invoice number sequence per owner.
3. Add recurring invoice duplicate-prevention lock.
4. Add PDF visual regression tests.

Senior projects:

1. Design multi-currency support with decimal precision rules.
2. Design tax-rule versioning so historical invoices remain auditable.
3. Design a reliable email outbox with retries and dead-letter status.
4. Design payment reconciliation and partial payments.

## Interview Prep From This App

Language/runtime:

- Why does [money.ts](../server/src/invoices/money.ts) use integers and basis points?
- What can go wrong with `Intl.NumberFormat` if formatting becomes business logic?

Framework:

- What belongs in React state in [App.tsx](../client/src/App.tsx), and what must come from the server?

System design:

- Design invoicing with recurring invoices. Junior: clients and invoices. Mid-level: money cents, status transitions, PDFs, emails. Senior: tax versioning, idempotent jobs, provider failures, audit trails, reconciliation.

Code review:

- What would you block if a PR uses floats for invoice totals?

Behavioral:

- "Tell me about reducing production risk." Use status machines and money utility boundaries as the example.

## Risk Register

| Risk | Evidence | Impact | Confidence | Suggested fix |
| --- | --- | --- | --- | --- |
| Invoice number collision | random number in [service.ts](../server/src/invoices/service.ts) | Failed create under collision | Medium | Per-owner sequence table |
| Email delivery not retried | [email/service.ts](../server/src/email/service.ts) | Missed invoices | High | Outbox worker with retry/backoff |
| Recurring clone duplicates possible | [recurring.ts](../server/src/jobs/recurring.ts), [service.ts](../server/src/invoices/service.ts) | Double billing | Medium | Idempotency key per rule/run date |
| PDF layout unverified | [render.ts](../server/src/pdf/render.ts) | Broken customer docs | Medium | Render snapshots/visual QA |

## Verification Notes

Created and inspected on 2026-07-04. Commands were limited to filesystem writes and reads; no dependency install, PDF rendering, worker execution, or tests were run.
