"use client";

import { Check } from "lucide-react";
import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface ToggleProps extends Omit<ComponentProps<"input">, "type" | "size"> {
  label: ReactNode;
  hint?: ReactNode;
}

export function Checkbox({ label, hint, className, ...props }: ToggleProps) {
  const id = useId();
  return (
    <div className={cn("flex items-start gap-2.5", className)}>
      <span className="relative mt-px grid size-5 shrink-0 place-items-center">
        <input
          id={id}
          type="checkbox"
          aria-describedby={hint ? `${id}-hint` : undefined}
          className="peer size-5 cursor-pointer appearance-none rounded-sm border border-line-strong bg-surface checked:border-primary-text checked:bg-primary-text disabled:cursor-not-allowed disabled:opacity-55"
          {...props}
        />
        <Check
          aria-hidden="true"
          strokeWidth={3}
          className="pointer-events-none absolute size-3.5 text-surface opacity-0 peer-checked:opacity-100"
        />
      </span>
      <div className="min-w-0 text-sm">
        <label htmlFor={props.id ?? id} className="text-ink">
          {label}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="text-muted">
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}

/** On/off setting. The label is on the left so a list of switches lines up. */
export function Switch({ label, hint, className, ...props }: ToggleProps) {
  const id = useId();
  return (
    <div className={cn("flex items-start justify-between gap-4", className)}>
      <div className="min-w-0 text-sm">
        <label htmlFor={props.id ?? id} className="font-semibold text-ink">
          {label}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="mt-0.5 text-muted">
            {hint}
          </p>
        )}
      </div>
      <span className="relative inline-flex h-6 w-10 shrink-0">
        <input
          id={id}
          type="checkbox"
          role="switch"
          aria-describedby={hint ? `${id}-hint` : undefined}
          className="peer h-6 w-10 cursor-pointer appearance-none rounded-full bg-line-strong transition-colors duration-100 checked:bg-primary-text disabled:cursor-not-allowed disabled:opacity-55"
          {...props}
        />
        <span className="pointer-events-none absolute top-0.5 left-0.5 size-5 rounded-full bg-surface transition-transform duration-100 peer-checked:translate-x-4" />
      </span>
    </div>
  );
}

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  icon?: ReactNode;
}

interface ChoiceProps<T extends string> {
  legend: string;
  /** Hides the legend visually when a heading already says it. */
  hideLegend?: boolean;
  options: ChoiceOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
}

/** One choice out of a few that need explaining. */
export function RadioCards<T extends string>({
  legend,
  hideLegend,
  options,
  value,
  onChange,
  disabled,
  className,
}: ChoiceProps<T>) {
  const name = useId();
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className={cn("mb-1.5 text-sm font-semibold", hideLegend && "sr-only")}>{legend}</legend>
      <div className={cn("grid gap-2 sm:grid-cols-3", className)}>
        {options.map((option) => (
          <label
            key={option.value}
            className="relative flex cursor-pointer gap-2.5 rounded-md border border-line-strong/60 bg-surface p-3 text-sm hover:bg-hover has-checked:border-primary-text has-checked:bg-primary-soft has-checked:inset-ring has-checked:inset-ring-primary-text has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="peer sr-only"
            />
            {option.icon && (
              <span className="mt-0.5 text-muted peer-checked:text-primary-text [&_svg]:size-4">{option.icon}</span>
            )}
            <span>
              <span className="block font-semibold text-ink">{option.label}</span>
              {option.hint && <span className="mt-0.5 block text-muted">{option.hint}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** One choice out of a few short ones, such as a filter or left/right. */
export function SegmentedControl<T extends string>({
  legend,
  hideLegend = true,
  options,
  value,
  onChange,
  disabled,
  className,
}: ChoiceProps<T>) {
  const name = useId();
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className={cn("mb-1.5 text-sm font-semibold", hideLegend && "sr-only")}>{legend}</legend>
      <div className={cn("inline-flex max-w-full overflow-x-auto rounded-md border border-line bg-sunken p-0.5", className)}>
        {options.map((option) => (
          <label
            key={option.value}
            className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-sm border border-transparent px-3 text-sm font-medium whitespace-nowrap text-muted hover:text-ink has-checked:border-line has-checked:bg-surface has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:-outline-offset-1 has-focus-visible:outline-focus [&_svg]:size-4"
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {option.icon}
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
