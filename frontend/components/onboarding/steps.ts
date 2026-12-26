export const STEPS = [
  { id: "business", label: "Your business" },
  { id: "knowledge", label: "What it knows" },
  { id: "look", label: "How it looks" },
  { id: "test", label: "Try it" },
  { id: "install", label: "Put it live" },
] as const;

export type StepId = (typeof STEPS)[number]["id"];

const SAVED_STEP = "onboarding-step";

export function parseStep(value: string | null): StepId | null {
  return STEPS.find((step) => step.id === value)?.id ?? null;
}

export function savedStep(): StepId | null {
  try {
    return parseStep(localStorage.getItem(SAVED_STEP));
  } catch {
    return null;
  }
}

export function saveStep(step: StepId | null) {
  try {
    if (step) localStorage.setItem(SAVED_STEP, step);
    else localStorage.removeItem(SAVED_STEP);
  } catch {
    // The address still holds the step, so a refresh works without storage.
  }
}
