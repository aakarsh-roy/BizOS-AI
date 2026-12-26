import type { Role } from "@/types";

/** What the interface offers. The server enforces the same rules on every call. */
export type Permission =
  | "edit_knowledge"
  | "edit_chatbot"
  | "install"
  | "manage_team"
  | "edit_workspace"
  | "delete_records"
  | "manage_billing"
  | "delete_workspace";

const OWNER_ONLY: Permission[] = ["manage_billing", "delete_workspace"];

export function can(role: Role | null, permission: Permission): boolean {
  if (role === "owner") return true;
  if (role === "admin") return !OWNER_ONLY.includes(permission);
  return false;
}
