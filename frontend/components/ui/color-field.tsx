"use client";

import { Check } from "lucide-react";
import { useState } from "react";
import { isHexColor, readableInk } from "@/lib/brand-color";
import { Field } from "./field";
import { Input } from "./input";

const SWATCHES = [
  { value: "#0b5d4a", name: "Evergreen" },
  { value: "#1f5f99", name: "Blue" },
  { value: "#23395b", name: "Navy" },
  { value: "#8c2f39", name: "Maroon" },
  { value: "#b4471f", name: "Rust" },
  { value: "#ffcf33", name: "Yellow" },
  { value: "#1c1f21", name: "Black" },
];

interface ColorFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

/** Ready colours plus any exact one. Only complete, valid colours reach `onChange`. */
export function ColorField({ label, value, onChange }: ColorFieldProps) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value !== text.toLowerCase()) setText(value);
  }
  const valid = isHexColor(text);

  const type = (next: string) => {
    const code = next.trim() && !next.trim().startsWith("#") ? `#${next.trim()}` : next.trim();
    setText(code);
    if (isHexColor(code)) onChange(code.toLowerCase());
  };

  return (
    <div className="grid gap-2.5">
      <Field
        label={label}
        hint="Pick one or enter your own colour code."
        error={valid ? null : "Enter a colour code with 6 characters, like #0b5d4a"}
      >
        <Input
          value={text}
          onChange={(event) => type(event.target.value)}
          maxLength={7}
          spellCheck={false}
          className="font-mono"
          trailing={
            <input
              type="color"
              aria-label={`${label}: open colour picker`}
              value={valid ? text : value}
              onChange={(event) => type(event.target.value)}
              className="mr-1 size-7 cursor-pointer rounded-sm border border-line-strong bg-transparent p-0.5"
            />
          }
        />
      </Field>
      <div role="group" aria-label={`${label}: ready colours`} className="flex flex-wrap gap-2">
        {SWATCHES.map((swatch) => (
          <button
            key={swatch.value}
            type="button"
            aria-label={swatch.name}
            aria-pressed={value === swatch.value}
            onClick={() => type(swatch.value)}
            className="grid size-8 place-items-center rounded-md border border-line-strong/60"
            style={{ background: swatch.value, color: readableInk(swatch.value) }}
          >
            {value === swatch.value && <Check aria-hidden="true" className="size-4" strokeWidth={3} />}
          </button>
        ))}
      </div>
    </div>
  );
}
