import { useMemo, useState } from "react";

type Status = "DRAFT" | "SENT" | "PAID" | "OVERDUE";
type Line = { description: string; quantity: number; unitAmountCents: number };

const initialLines: Line[] = [
  { description: "Product strategy workshop", quantity: 1, unitAmountCents: 150000 },
  { description: "Implementation planning", quantity: 2, unitAmountCents: 50000 }
];

function formatCents(cents: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

export default function App() {
  const [status, setStatus] = useState<Status>("DRAFT");
  const [lines, setLines] = useState(initialLines);
  const subtotalCents = useMemo(() => lines.reduce((sum, line) => sum + line.quantity * line.unitAmountCents, 0), [lines]);
  const taxCents = Math.round(subtotalCents * 0.0875);
  const totalCents = subtotalCents + taxCents;

  function updateQuantity(index: number, quantity: number) {
    setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, quantity } : line));
  }

  return (
    <main className="invoice-shell">
      <section className="workspace">
        <header>
          <h1>Invoice INV-2026-10001</h1>
          <span className={`status ${status.toLowerCase()}`}>{status}</span>
        </header>

        <div className="client">
          <strong>Northstar Studio</strong>
          <span>billing@northstar.example</span>
        </div>

        <div className="line-grid">
          {lines.map((line, index) => (
            <div className="line" key={line.description}>
              <span>{line.description}</span>
              <input type="number" min={1} value={line.quantity} onChange={(event) => updateQuantity(index, Number(event.target.value))} />
              <strong>{formatCents(line.quantity * line.unitAmountCents)}</strong>
            </div>
          ))}
        </div>
      </section>

      <aside className="summary">
        <h2>Summary</h2>
        <div><span>Subtotal</span><strong>{formatCents(subtotalCents)}</strong></div>
        <div><span>Tax</span><strong>{formatCents(taxCents)}</strong></div>
        <div className="total"><span>Total</span><strong>{formatCents(totalCents)}</strong></div>
        <button onClick={() => setStatus("SENT")} disabled={status !== "DRAFT"}>Send invoice</button>
        <button onClick={() => setStatus("PAID")} disabled={status === "PAID"}>Mark paid</button>
      </aside>
    </main>
  );
}
