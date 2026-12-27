"use client";

import { AlertCircle, Plus, X } from "lucide-react";
import { useId, useRef, type ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { Button, IconButton } from "./button";
import { Input } from "./input";

interface TextListProps {
  legend: string;
  /** Hides the legend visually when a heading already says it. */
  hideLegend?: boolean;
  hint?: string;
  /** Name of one entry, such as "Question". Read as "Question 1". */
  itemLabel: string;
  addLabel: string;
  values: string[];
  onChange: (values: string[]) => void;
  max: number;
  error?: string | null;
  /** Problems of single entries, by position. */
  itemErrors?: Record<number, string | undefined>;
  inputProps?: Omit<ComponentProps<"input">, "value" | "onChange" | "prefix">;
}

/** A short list of texts, each in its own field. */
export function TextList({
  legend,
  hideLegend,
  hint,
  itemLabel,
  addLabel,
  values,
  onChange,
  max,
  error,
  itemErrors,
  inputProps,
}: TextListProps) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  const add = () => {
    onChange([...values, ""]);
    requestAnimationFrame(() => list.current?.querySelector<HTMLInputElement>("li:last-child input")?.focus());
  };

  /** The button that was pressed goes away with the last row, so the keyboard moves on to what is left. */
  const remove = (index: number) => {
    onChange(values.filter((_, at) => at !== index));
    requestAnimationFrame(() => {
      const rows = list.current?.querySelectorAll<HTMLElement>("li button");
      (rows?.[Math.min(index, rows.length - 1)] ?? addButton.current)?.focus();
    });
  };

  return (
    <fieldset aria-describedby={hint ? `${id}-hint` : undefined} className="min-w-0">
      <legend className={cn("text-sm font-semibold", hideLegend && "sr-only")}>{legend}</legend>
      {hint && (
        <p id={`${id}-hint`} className="mt-0.5 text-sm text-muted">
          {hint}
        </p>
      )}
      <div ref={list}>
        {values.length > 0 && (
          <ul className="mt-2.5 grid gap-2">
            {values.map((value, index) => {
              const problem = itemErrors?.[index] ?? (index === 0 ? error : null);
              return (
                <li key={index}>
                  <div className="flex items-center gap-1.5">
                    <div className="min-w-0 flex-1">
                      <Input
                        {...inputProps}
                        aria-label={`${itemLabel} ${index + 1}`}
                        aria-invalid={problem ? true : undefined}
                        aria-describedby={problem ? `${id}-error-${index}` : undefined}
                        value={value}
                        onChange={(event) => onChange(values.map((old, at) => (at === index ? event.target.value : old)))}
                      />
                    </div>
                    <IconButton
                      label={`Remove ${itemLabel.toLowerCase()} ${index + 1}`}
                      onClick={() => remove(index)}
                    >
                      <X />
                    </IconButton>
                  </div>
                  {problem && (
                    <p id={`${id}-error-${index}`} className="mt-1.5 flex items-start gap-1.5 text-sm text-danger">
                      <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                      {problem}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {values.length < max && (
        <Button ref={addButton} size="sm" variant="secondary" onClick={add} className="mt-2.5">
          <Plus aria-hidden="true" /> {addLabel}
        </Button>
      )}
    </fieldset>
  );
}
