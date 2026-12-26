/*
  Prices on the public page. EDIT HERE: nothing else needs to change.

  - Set SHOW_PRICING=false in the environment to hide the whole section.
  - Keep plan names and reply limits the same as the plans the backend enforces.
  - Limits are proposals to test, see docs/internal/RESEARCH.md section 5.
*/

export interface Plan {
  id: string;
  name: string;
  /** Monthly price as shown, tax not included. */
  price: string;
  audience: string;
  repliesPerMonth: number;
  features: string[];
  /** The plan most shops should pick. */
  recommended?: boolean;
}

export const PRICING_NOTE = "Early pricing, in Indian rupees per month, without GST. It may change for new customers.";

export const PLANS: Plan[] = [
  {
    id: "free",
    name: "Free",
    price: "₹0",
    audience: "See if it works for you",
    repliesPerMonth: 100,
    features: ["1 chatbot on 1 website", "Leads, tickets and handoff", "Unanswered questions list"],
  },
  {
    id: "starter",
    name: "Starter",
    price: "₹1,199",
    audience: "For a typical shop or clinic",
    repliesPerMonth: 1000,
    features: ["Everything in Free", "Website re-read every day or week", "Team members"],
    recommended: true,
  },
  {
    id: "growth",
    name: "Growth",
    price: "₹3,499",
    audience: "For a busier website",
    repliesPerMonth: 4000,
    features: ["Everything in Starter", "Your chat without our name on it", "Send events to other tools"],
  },
];

export function showPricing(): boolean {
  return process.env.SHOW_PRICING?.trim().toLowerCase() !== "false";
}
