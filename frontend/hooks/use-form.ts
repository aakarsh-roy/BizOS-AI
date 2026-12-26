"use client";

import { useState, type FormEvent } from "react";
import { ApiError, errorMessage, isLimit } from "@/lib/api";

type Errors<T> = Partial<Record<keyof T & string, string>>;

/**
 * Small form state: values, field errors from our checks and from the server,
 * and focus on the first field that needs fixing.
 */
export function useForm<T extends Record<string, unknown>>(options: {
  initial: T;
  validate?: (values: T) => Errors<T>;
  onSubmit: (values: T) => Promise<void>;
}) {
  const [values, setValues] = useState<T>(options.initial);
  const [errors, setErrors] = useState<Errors<T>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [limitReached, setLimitReached] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const setValue = <K extends keyof T & string>(name: K, value: T[K]) => {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => (current[name] ? { ...current, [name]: undefined } : current));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const element = event.currentTarget;
    const focusFirstError = () =>
      requestAnimationFrame(() => element.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());
    if (submitting) return;
    setFormError(null);
    setLimitReached(false);
    const found = options.validate?.(values) ?? {};
    setErrors(found);
    if (Object.values(found).some(Boolean)) {
      focusFirstError();
      return;
    }
    setSubmitting(true);
    try {
      await options.onSubmit(values);
    } catch (error) {
      const fields = error instanceof ApiError ? error.fields : {};
      const known = Object.fromEntries(Object.entries(fields).filter(([name]) => name in values)) as Errors<T>;
      setErrors(known);
      if (Object.keys(known).length > 0) focusFirstError();
      else setFormError(errorMessage(error));
      setLimitReached(isLimit(error));
    } finally {
      setSubmitting(false);
    }
  };

  /** Spread on a text input: value, onChange and name. */
  const field = <K extends keyof T & string>(name: K) => ({
    name,
    value: values[name] as string,
    onChange: (event: { target: { value: string } }) => setValue(name, event.target.value as T[K]),
  });

  return { values, setValue, setValues, errors, setErrors, formError, limitReached, submitting, handleSubmit, field };
}
