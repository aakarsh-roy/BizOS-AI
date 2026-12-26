"use client";

import { ChevronDown, Eye, EyeOff, Search, X } from "lucide-react";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useFieldProps } from "./field";

/* 16px on phones stops iOS from zooming into the field. */
const CONTROL =
  "w-full rounded-md border border-line-strong bg-surface text-base text-ink placeholder:text-subtle sm:text-sm " +
  "transition-colors duration-100 hover:border-muted " +
  "focus:border-focus focus:outline-2 focus:outline-offset-0 focus:outline-focus " +
  "aria-invalid:border-danger disabled:cursor-not-allowed disabled:border-line disabled:bg-sunken disabled:text-muted";

interface InputProps extends Omit<ComponentProps<"input">, "prefix"> {
  /** Fixed content inside the left edge, such as an icon. */
  leading?: ReactNode;
  trailing?: ReactNode;
}

export function Input({ className, leading, trailing, ...props }: InputProps) {
  const field = useFieldProps();
  const control = (
    <input {...field} {...props} className={cn(CONTROL, "h-10 px-3", leading && "pl-9", trailing && "pr-11", className)} />
  );
  if (!leading && !trailing) return control;
  return (
    <div className="relative">
      {leading && (
        <span className="pointer-events-none absolute inset-y-0 left-0 grid w-9 place-items-center text-subtle [&_svg]:size-4">
          {leading}
        </span>
      )}
      {control}
      {trailing && <span className="absolute inset-y-0 right-1 flex items-center">{trailing}</span>}
    </div>
  );
}

const INNER_BUTTON = "grid size-8 place-items-center rounded-sm text-muted hover:bg-hover hover:text-ink [&_svg]:size-4";

/** Password field with a show/hide button. Set `autoComplete` so password managers can help. */
export function PasswordInput(props: Omit<InputProps, "type" | "trailing"> & { autoComplete: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <Input
      {...props}
      type={visible ? "text" : "password"}
      spellCheck={false}
      autoCapitalize="none"
      trailing={
        <button
          type="button"
          onClick={() => setVisible(!visible)}
          aria-label={visible ? "Hide password" : "Show password"}
          className={INNER_BUTTON}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      }
    />
  );
}

export function Textarea({ className, rows = 4, ...props }: ComponentProps<"textarea">) {
  const field = useFieldProps();
  return <textarea {...field} rows={rows} {...props} className={cn(CONTROL, "min-h-20 resize-y px-3 py-2", className)} />;
}

interface SelectProps extends ComponentProps<"select"> {
  options?: { value: string; label: string; disabled?: boolean }[];
}

/** The browser's own select: best on phones and with a keyboard. */
export function Select({ className, options, children, ...props }: SelectProps) {
  const field = useFieldProps();
  return (
    <div className={cn("relative", className)}>
      <select {...field} {...props} className={cn(CONTROL, "h-10 appearance-none pr-9 pl-3 text-ellipsis")}>
        {options?.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
        {children}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute top-3 right-3 size-4 text-muted" />
    </div>
  );
}

interface SearchInputProps {
  label: string;
  value: string;
  /** Called shortly after typing stops, so it can drive an API call directly. */
  onChange: (value: string) => void;
  placeholder?: string;
  delayMs?: number;
  className?: string;
}

export function SearchInput({ label, value, onChange, placeholder, delayMs = 250, className }: SearchInputProps) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  const [sent, setSent] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Follow changes from outside, such as "clear all filters", but not the echo of
  // our own change, which may arrive while the person is already typing more.
  if (value !== seen) {
    setSeen(value);
    if (value !== sent) setText(value);
  }
  useEffect(() => () => clearTimeout(timer.current), []);

  const update = (next: string, wait: number) => {
    setText(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setSent(next.trim());
      onChange(next.trim());
    }, wait);
  };

  return (
    <div role="search" className={cn("min-w-0", className)}>
      <Input
        type="search"
        aria-label={label}
        placeholder={placeholder ?? label}
        value={text}
        onChange={(event) => update(event.target.value, delayMs)}
        leading={<Search aria-hidden="true" />}
        className="[&::-webkit-search-cancel-button]:hidden"
        trailing={
          text ? (
            <button type="button" aria-label="Clear search" onClick={() => update("", 0)} className={INNER_BUTTON}>
              <X />
            </button>
          ) : undefined
        }
      />
    </div>
  );
}
