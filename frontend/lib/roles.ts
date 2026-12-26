import type { Role } from "@/types";

/** The roles in plain words. The same text everywhere a role is shown or chosen. */
export const ROLES: Record<Role, { name: string; text: string }> = {
  owner: { name: "Owner", text: "Can do everything, including the plan and deleting the workspace." },
  admin: { name: "Admin", text: "Manages the chatbot, knowledge, team and settings. Can't change the plan." },
  agent: { name: "Agent", text: "Answers visitors and follows up leads and tickets. Can't change settings." },
};
