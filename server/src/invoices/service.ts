import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { ConflictError, NotFoundError, type SessionUser } from "@learning/shared";
import { calculateInvoiceTotals, lineAmountCents, type LineInput } from "./money.js";
import { nextInvoiceStatus, type InvoiceAction, type InvoiceStatus } from "./status.js";

const prisma = new PrismaClient();

export async function createInvoice(actor: SessionUser, input: {
  clientId: string;
  dueDate: Date;
  currency?: string;
  lines: LineInput[];
  recurring?: { cadence: "WEEKLY" | "MONTHLY" | "QUARTERLY" | "YEARLY"; nextRunAt: Date };
}) {
  const client = await prisma.client.findFirst({ where: { id: input.clientId, ownerId: actor.id } });
  if (!client) throw new NotFoundError("Client");

  const taxRule = await prisma.taxRule.findUnique({ where: { region: client.taxRegion } });
  const totals = calculateInvoiceTotals(input.lines, taxRule?.rateBps ?? 0);
  const number = `INV-${new Date().getFullYear()}-${crypto.randomInt(10000, 99999)}`;

  return prisma.invoice.create({
    data: {
      ownerId: actor.id,
      clientId: input.clientId,
      number,
      dueDate: input.dueDate,
      currency: input.currency ?? "USD",
      ...totals,
      lineItems: {
        create: input.lines.map((line) => ({
          ...line,
          amountCents: lineAmountCents(line)
        }))
      },
      recurringRule: input.recurring ? { create: input.recurring } : undefined
    },
    include: { client: true, lineItems: true, recurringRule: true }
  });
}

export async function transitionInvoice(actor: SessionUser, invoiceId: string, action: InvoiceAction) {
  return prisma.$transaction(async (tx) => {
    const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, ownerId: actor.id } });
    if (!invoice) throw new NotFoundError("Invoice");

    const nextStatus = nextInvoiceStatus(invoice.status as InvoiceStatus, action, actor.roles);
    const paymentToken = action === "send" ? crypto.randomBytes(32).toString("base64url") : invoice.paymentToken;

    return tx.invoice.update({
      where: { id: invoice.id },
      data: {
        status: nextStatus,
        sentAt: action === "send" ? new Date() : invoice.sentAt,
        paidAt: action === "markPaid" ? new Date() : invoice.paidAt,
        paymentToken
      },
      include: { client: true, lineItems: true }
    });
  });
}

export async function getInvoiceForOwner(actor: SessionUser, invoiceId: string) {
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, ownerId: actor.id },
    include: { client: true, lineItems: true, recurringRule: true }
  });
  if (!invoice) throw new NotFoundError("Invoice");
  return invoice;
}

export async function getPublicInvoice(paymentToken: string) {
  const invoice = await prisma.invoice.findUnique({
    where: { paymentToken },
    include: { client: true, lineItems: true }
  });
  if (!invoice || invoice.status === "DRAFT" || invoice.status === "VOID") throw new NotFoundError("Invoice");
  return invoice;
}

export async function markOverdueInvoices(now = new Date()) {
  return prisma.invoice.updateMany({
    where: { status: "SENT", dueDate: { lt: now } },
    data: { status: "OVERDUE" }
  });
}

export async function cloneRecurringInvoice(ruleId: string) {
  return prisma.$transaction(async (tx) => {
    const rule = await tx.recurringRule.findUnique({
      where: { id: ruleId },
      include: { invoice: { include: { lineItems: true } } }
    });
    if (!rule || !rule.active) throw new ConflictError("Recurring rule is not active");

    const nextDueDate = new Date(rule.nextRunAt);
    nextDueDate.setDate(nextDueDate.getDate() + 14);

    const clone = await tx.invoice.create({
      data: {
        ownerId: rule.invoice.ownerId,
        clientId: rule.invoice.clientId,
        number: `INV-${new Date().getFullYear()}-${crypto.randomInt(10000, 99999)}`,
        dueDate: nextDueDate,
        currency: rule.invoice.currency,
        subtotalCents: rule.invoice.subtotalCents,
        taxCents: rule.invoice.taxCents,
        totalCents: rule.invoice.totalCents,
        lineItems: {
          create: rule.invoice.lineItems.map((line) => ({
            description: line.description,
            quantity: line.quantity,
            unitAmountCents: line.unitAmountCents,
            amountCents: line.amountCents,
            taxable: line.taxable
          }))
        }
      }
    });

    await tx.recurringRule.update({
      where: { id: rule.id },
      data: {
        lastGeneratedAt: new Date(),
        nextRunAt: advance(rule.nextRunAt, rule.cadence)
      }
    });

    return clone;
  });
}

function advance(date: Date, cadence: "WEEKLY" | "MONTHLY" | "QUARTERLY" | "YEARLY") {
  const next = new Date(date);
  if (cadence === "WEEKLY") next.setDate(next.getDate() + 7);
  if (cadence === "MONTHLY") next.setMonth(next.getMonth() + 1);
  if (cadence === "QUARTERLY") next.setMonth(next.getMonth() + 3);
  if (cadence === "YEARLY") next.setFullYear(next.getFullYear() + 1);
  return next;
}
