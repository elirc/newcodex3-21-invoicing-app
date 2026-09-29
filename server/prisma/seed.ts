import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  await prisma.emailDelivery.deleteMany();
  await prisma.recurringRule.deleteMany();
  await prisma.invoiceLineItem.deleteMany();
  await prisma.invoice.deleteMany();
  await prisma.taxRule.deleteMany();
  await prisma.client.deleteMany();
  await prisma.user.deleteMany();

  const owner = await prisma.user.create({ data: { id: "owner-1", email: "owner@example.com", name: "Billing Owner" } });
  await prisma.taxRule.createMany({
    data: [
      { region: "US-CA", label: "California Sales Tax", rateBps: 875 },
      { region: "US-WA", label: "Washington Sales Tax", rateBps: 650 }
    ]
  });
  const client = await prisma.client.create({
    data: {
      ownerId: owner.id,
      name: "Northstar Studio",
      billingEmail: "billing@northstar.example",
      billingAddress: "100 Market St, San Francisco, CA",
      taxRegion: "US-CA"
    }
  });
  await prisma.invoice.create({
    data: {
      ownerId: owner.id,
      clientId: client.id,
      number: "INV-2026-10001",
      status: "SENT",
      dueDate: new Date("2026-08-15T00:00:00Z"),
      sentAt: new Date("2026-07-20T00:00:00Z"),
      paymentToken: "demo-payment-token",
      subtotalCents: 250000,
      taxCents: 21875,
      totalCents: 271875,
      lineItems: {
        create: [
          { description: "Product strategy workshop", quantity: 1, unitAmountCents: 150000, amountCents: 150000, taxable: true },
          { description: "Implementation planning", quantity: 2, unitAmountCents: 50000, amountCents: 100000, taxable: true }
        ]
      }
    }
  });
}

main().finally(async () => prisma.$disconnect());
