import { PrismaClient } from "@prisma/client";
import { Resend } from "resend";

const prisma = new PrismaClient();
const resend = new Resend(process.env.RESEND_API_KEY ?? "re_learning");

export async function sendInvoiceEmail(invoiceId: string) {
  const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId }, include: { client: true } });
  if (!invoice || !invoice.paymentToken) throw new Error("Invoice must be sent before email delivery");

  const paymentUrl = `${process.env.WEB_ORIGIN ?? "http://localhost:5173"}/pay/${invoice.paymentToken}`;
  const delivery = await prisma.emailDelivery.create({
    data: {
      invoiceId,
      to: invoice.client.billingEmail,
      subject: `Invoice ${invoice.number}`,
      status: "PENDING"
    }
  });

  try {
    const result = await resend.emails.send({
      from: process.env.EMAIL_FROM ?? "billing@example.com",
      to: invoice.client.billingEmail,
      subject: `Invoice ${invoice.number}`,
      html: `<p>Your invoice is ready. Pay here: <a href="${paymentUrl}">${paymentUrl}</a></p>`
    });

    return prisma.emailDelivery.update({
      where: { id: delivery.id },
      data: { status: "SENT", providerId: result.data?.id, sentAt: new Date() }
    });
  } catch (error) {
    return prisma.emailDelivery.update({
      where: { id: delivery.id },
      data: { status: "FAILED", error: error instanceof Error ? error.message : "Unknown error" }
    });
  }
}
