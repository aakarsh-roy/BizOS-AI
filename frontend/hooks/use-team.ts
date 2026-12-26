"use client";

import { useSession } from "@/components/app/session";
import type { Person, Team } from "@/types";
import { useApi } from "./use-api";

/** People who can take on a conversation, lead or ticket. The current user comes first. */
export function useTeam(): { id: string; label: string }[] {
  const { user } = useSession();
  const { data } = useApi<Team>("/team", { revalidateOnFocus: false });
  const others = (data?.members ?? []).filter((member) => member.id !== user.id);
  return [{ id: user.id, label: `${user.name} (you)` }, ...others.map(({ id, name }) => ({ id, label: name }))];
}

/** Options for an "assigned to" select. Keeps the current person listed while the team loads. */
export function useAssigneeOptions(current: Person | null): { value: string; label: string }[] {
  const team = useTeam();
  const options = [{ value: "", label: "Nobody" }, ...team.map(({ id, label }) => ({ value: id, label }))];
  if (current && !team.some(({ id }) => id === current.id)) options.push({ value: current.id, label: current.name });
  return options;
}

/** Options for an "assigned to" filter. */
export function useAssigneeFilter(): { value: string; label: string }[] {
  const { user } = useSession();
  const others = useTeam().filter(({ id }) => id !== user.id);
  return [
    { value: "", label: "Anyone" },
    { value: "me", label: "Me" },
    { value: "none", label: "Nobody" },
    ...others.map(({ id, label }) => ({ value: id, label })),
  ];
}
