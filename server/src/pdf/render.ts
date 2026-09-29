import PDFDocument from "pdfkit";
import { formatCents } from "../invoices/money.js";

type PrintableInvoice = {
  number: string;
  currency: string;
  dueDate: Date;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  client: { name: string; billingEmail: string; billingAddress: string };
  lineItems: Array<{ description: string; quantity: number; unitAmountCents: number; amountCents: number }>;
};

export async function renderInvoicePdf(invoice: PrintableInvoice): Promise<Buffer> {
  const doc = new PDFDocument({ size: "LETTER", margin: 48 });
  const chunks: Buffer[] = [];

  doc.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  doc.fontSize(22).text(`Invoice ${invoice.number}`);
  doc.moveDown();
  doc.fontSize(10).text(`Bill to: ${invoice.client.name}`);
  doc.text(invoice.client.billingEmail);
  doc.text(invoice.client.billingAddress);
  doc.text(`Due: ${invoice.dueDate.toISOString().slice(0, 10)}`);
  doc.moveDown();

  for (const item of invoice.lineItems) {
    doc.text(`${item.description} x${item.quantity} @ ${formatCents(item.unitAmountCents, invoice.currency)} = ${formatCents(item.amountCents, invoice.currency)}`);
  }

  doc.moveDown();
  doc.text(`Subtotal: ${formatCents(invoice.subtotalCents, invoice.currency)}`);
  doc.text(`Tax: ${formatCents(invoice.taxCents, invoice.currency)}`);
  doc.fontSize(14).text(`Total: ${formatCents(invoice.totalCents, invoice.currency)}`);
  doc.end();

  return done;
}
