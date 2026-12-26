"use client";

import { AlertCircle } from "lucide-react";
import { createContext, use, useId, useMemo, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface FieldState {
  id: string;
  describedBy: string | undefined;
  invalid: boolean;
  required: boolean;
}

const FieldContext = createContext<FieldState | null>(null);

/** Attributes that connect a control to its Field. Explicit props on the control win. */
export function useFieldProps(): {
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
  required?: boolean;
} {
  const field = use(FieldContext);
  if (!field) return {};
  return {
    id: field.id,
    "aria-describedby": field.describedBy,
    "aria-invalid": field.invalid || undefined,
    required: field.required || undefined,
  };
}

interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  /** Shows "Optional" next to the label. */
  optional?: boolean;
  /** Extra content on the label line, for example a link or a counter. */
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}

/** Label, hint and error around one control. Wires ids and ARIA for Input, Textarea and Select. */
export function Field({ label, hint, error, required = false, optional, aside, className, children }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [error && errorId, hint && hintId].filter(Boolean).join(" ") || undefined;
  const invalid = Boolean(error);
  const state = useMemo(() => ({ id, describedBy, invalid, required }), [id, describedBy, invalid, required]);

  return (
    <div className={cn("grid gap-1.5", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-semibold text-ink">
          {label}
          {optional && <span className="ml-1.5 font-normal text-subtle">Optional</span>}
        </label>
        {aside && <div className="text-sm text-muted">{aside}</div>}
      </div>
      <FieldContext value={state}>{children}</FieldContext>
      {error && (
        <p id={errorId} className="flex items-start gap-1.5 text-sm text-danger">
          <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}
      {hint && (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
