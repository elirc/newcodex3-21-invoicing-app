# 21. Invoicing App

Enterprise patterns demonstrated:

- Client and invoice domain modeling with line items.
- Money handling in integer cents and basis points, never floats.
- Tax rules applied server-side.
- Status transitions for draft, sent, paid, overdue, void.
- Server-side PDF rendering for invoice documents.
- Public payment links and invoice email delivery boundaries.
- BullMQ-style recurring invoice jobs.

The app is a learning scaffold. It is intentionally designed to be read and extended without requiring dependencies to be installed.
