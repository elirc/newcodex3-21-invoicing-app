import { Router } from "express";
import { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { asyncRoute, requireAuth, type AuthedRequest } from "@learning/shared";

const prisma = new PrismaClient();
const router = Router();

const clientSchema = z.object({
  name: z.string().min(1),
  billingEmail: z.string().email(),
  billingAddress: z.string().min(1),
  taxRegion: z.string().min(2)
});

router.get("/", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const clients = await prisma.client.findMany({ where: { ownerId: req.user!.id }, orderBy: { name: "asc" } });
  res.json({ clients });
}));

router.post("/", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const input = clientSchema.parse(req.body);
  const client = await prisma.client.create({ data: { ...input, ownerId: req.user!.id } });
  res.status(201).json({ client });
}));

export default router;
