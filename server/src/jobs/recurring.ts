import { Queue, Worker } from "bullmq";
import { PrismaClient } from "@prisma/client";
import { cloneRecurringInvoice, markOverdueInvoices } from "../invoices/service.js";

const connection = { host: process.env.REDIS_HOST ?? "localhost", port: Number(process.env.REDIS_PORT ?? 6379) };
const prisma = new PrismaClient();

export const invoiceQueue = new Queue("invoice-jobs", { connection });

export async function scheduleRecurringSweep() {
  await invoiceQueue.add("recurring-sweep", {}, { repeat: { pattern: "0 * * * *" }, jobId: "recurring-sweep" });
  await invoiceQueue.add("overdue-sweep", {}, { repeat: { pattern: "0 0 * * *" }, jobId: "overdue-sweep" });
}

export function startInvoiceWorker() {
  return new Worker("invoice-jobs", async (job) => {
    if (job.name === "overdue-sweep") return markOverdueInvoices();
    if (job.name === "recurring-sweep") {
      const rules = await prisma.recurringRule.findMany({
        where: { active: true, nextRunAt: { lte: new Date() } },
        select: { id: true }
      });
      for (const rule of rules) {
        await cloneRecurringInvoice(rule.id);
      }
      return { generated: rules.length };
    }
    return { skipped: true };
  }, { connection });
}
