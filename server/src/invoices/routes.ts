import { Router } from "express";
import { z } from "zod";
import { asyncRoute, requireAuth, type AuthedRequest } from "@learning/shared";
import { sendInvoiceEmail } from "../email/service.js";
import { getInvoiceForOwner, getPublicInvoice, createInvoice, transitionInvoice } from "./service.js";
import { renderInvoicePdf } from "../pdf/render.js";

const router = Router();

const lineSchema = z.object({
  description: z.string().min(1),
  quantity: z.number().int().positive(),
  unitAmountCents: z.number().int().nonnegative(),
  taxable: z.boolean().default(true)
});

const invoiceSchema = z.object({
  clientId: z.string(),
  dueDate: z.string().datetime(),
  currency: z.string().default("USD"),
  lines: z.array(lineSchema).min(1),
  recurring: z.object({
    cadence: z.enum(["WEEKLY", "MONTHLY", "QUARTERLY", "YEARLY"]),
    nextRunAt: z.string().datetime()
  }).optional()
});

router.post("/", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const input = invoiceSchema.parse(req.body);
  const invoice = await createInvoice(req.user!, {
    ...input,
    dueDate: new Date(input.dueDate),
    recurring: input.recurring ? { cadence: input.recurring.cadence, nextRunAt: new Date(input.recurring.nextRunAt) } : undefined
  });
  res.status(201).json({ invoice });
}));

router.get("/public/:paymentToken", asyncRoute(async (req, res) => {
  res.json({ invoice: await getPublicInvoice(req.params.paymentToken) });
}));

router.get("/:invoiceId", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  res.json({ invoice: await getInvoiceForOwner(req.user!, req.params.invoiceId) });
}));

router.post("/:invoiceId/send-email", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  await getInvoiceForOwner(req.user!, req.params.invoiceId);
  res.json({ delivery: await sendInvoiceEmail(req.params.invoiceId) });
}));

router.get("/:invoiceId/pdf", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const invoice = await getInvoiceForOwner(req.user!, req.params.invoiceId);
  const pdf = await renderInvoicePdf(invoice);
  res.contentType("application/pdf").send(pdf);
}));

router.post("/:invoiceId/transitions/:action", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const action = z.enum(["send", "markPaid", "markOverdue", "void", "reopenDraft"]).parse(req.params.action);
  const invoice = await transitionInvoice(req.user!, req.params.invoiceId, action);
  res.json({ invoice });
}));

export default router;
