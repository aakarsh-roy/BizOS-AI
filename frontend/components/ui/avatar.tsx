import { cn } from "@/lib/utils";

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return letters.map((word) => Array.from(word)[0]?.toUpperCase() ?? "").join("") || "?";
}

/** Decorative: always show the name next to it. */
export function Avatar({ name, size = "md", className }: { name: string; size?: "sm" | "md" | "lg"; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-full border border-line bg-sunken font-semibold text-muted select-none",
        { sm: "size-6 text-[0.625rem]", md: "size-8 text-xs", lg: "size-10 text-sm" }[size],
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
