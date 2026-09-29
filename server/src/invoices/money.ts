import { ValidationError } from "@learning/shared";

export type MoneyBreakdown = {
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
};

export type LineInput = {
  description: string;
  quantity: number;
  unitAmountCents: number;
  taxable: boolean;
};

export function lineAmountCents(line: Pick<LineInput, "quantity" | "unitAmountCents">): number {
  if (!Number.isInteger(line.quantity) || line.quantity < 1) throw new ValidationError("Line quantity must be a positive integer");
  if (!Number.isInteger(line.unitAmountCents) || line.unitAmountCents < 0) throw new ValidationError("Line unit amount must be integer cents");
  return line.quantity * line.unitAmountCents;
}

export function calculateInvoiceTotals(lines: LineInput[], taxRateBps: number): MoneyBreakdown {
  if (!Number.isInteger(taxRateBps) || taxRateBps < 0) throw new ValidationError("Tax rate must be basis points");

  const subtotalCents = lines.reduce((sum, line) => sum + lineAmountCents(line), 0);
  const taxableCents = lines.filter((line) => line.taxable).reduce((sum, line) => sum + lineAmountCents(line), 0);
  const taxCents = Math.round((taxableCents * taxRateBps) / 10_000);

  return {
    subtotalCents,
    taxCents,
    totalCents: subtotalCents + taxCents
  };
}

export function formatCents(cents: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}
