import cors from "cors";
import express from "express";
import helmet from "helmet";
import { errorHandler } from "@learning/shared";
import clientRoutes from "./clients/routes.js";
import invoiceRoutes from "./invoices/routes.js";

const app = express();

app.use(helmet());
app.use(cors({ origin: process.env.WEB_ORIGIN ?? "http://localhost:5173", credentials: true }));
app.use(express.json());
app.use((req, _res, next) => {
  req.user = { id: req.header("x-user-id") ?? "owner-1", email: req.header("x-user-email") ?? "owner@example.com", roles: [req.header("x-admin") ? "admin" : "member"] };
  next();
});

app.get("/health", (_req, res) => res.json({ ok: true, service: "invoicing-app" }));
app.use("/api/clients", clientRoutes);
app.use("/api/invoices", invoiceRoutes);
app.use(errorHandler);

app.listen(process.env.PORT ?? 4021, () => {
  console.log("Invoicing API listening");
});
