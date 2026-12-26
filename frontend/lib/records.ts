import { oneOf, pageNumber, text } from "./url-state";

const STATUS = {
  leads: ["new", "contacted", "qualified", "won", "lost"],
  tickets: ["open", "in_progress", "resolved", "closed"],
};

/** What the address of each list may contain. `id` opens a record. */
export const LEADS_URL = { id: text(40), q: text(), status: oneOf(STATUS.leads), assignee: text(40), page: pageNumber() };
export const TICKETS_URL = {
  id: text(40),
  q: text(),
  status: oneOf(STATUS.tickets),
  priority: oneOf(["urgent", "high", "medium", "low"]),
  assignee: text(40),
  page: pageNumber(),
};
