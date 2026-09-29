import { ConflictError, type Role } from "@learning/shared";

export type InvoiceStatus = "DRAFT" | "SENT" | "PAID" | "OVERDUE" | "VOID";
export type InvoiceAction = "send" | "markPaid" | "markOverdue" | "void" | "reopenDraft";

const transitions: Record<InvoiceAction, { from: InvoiceStatus[]; to: InvoiceStatus; roles: Role[] }> = {
  send: { from: ["DRAFT"], to: "SENT", roles: ["admin", "member"] },
  markPaid: { from: ["SENT", "OVERDUE"], to: "PAID", roles: ["admin", "member"] },
  markOverdue: { from: ["SENT"], to: "OVERDUE", roles: ["admin", "member"] },
  void: { from: ["DRAFT", "SENT", "OVERDUE"], to: "VOID", roles: ["admin"] },
  reopenDraft: { from: ["VOID"], to: "DRAFT", roles: ["admin"] }
};

export function nextInvoiceStatus(current: InvoiceStatus, action: InvoiceAction, roles: Role[]): InvoiceStatus {
  const transition = transitions[action];
  if (!transition.from.includes(current)) {
    throw new ConflictError(`Cannot ${action} invoice from ${current}`, { current, action });
  }
  if (!transition.roles.some((role) => roles.includes(role))) {
    throw new ConflictError(`Role cannot ${action} invoice`, { action, requiredRoles: transition.roles });
  }
  return transition.to;
}
