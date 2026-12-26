import { cn } from "@/lib/utils";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "attention";
export type ButtonSize = "sm" | "md" | "lg";

const BASE =
  "relative inline-flex shrink-0 items-center justify-center gap-2 rounded-md border font-semibold whitespace-nowrap select-none " +
  "transition-colors duration-100 disabled:cursor-not-allowed disabled:opacity-55 aria-disabled:cursor-not-allowed aria-disabled:opacity-55 " +
  "[&_svg]:shrink-0";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "border-transparent bg-primary text-primary-ink hover:bg-primary-hover",
  secondary: "border-line-strong/60 bg-surface text-ink hover:bg-hover",
  ghost: "border-transparent bg-transparent text-muted hover:bg-hover hover:text-ink",
  danger: "border-transparent bg-danger-fill text-white hover:bg-danger-fill/90",
  attention: "border-transparent bg-attention text-attention-ink hover:bg-attention/85",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "h-8 px-2.5 text-sm [&_svg]:size-4",
  md: "h-10 px-3.5 text-sm [&_svg]:size-4",
  lg: "h-12 px-5 text-base [&_svg]:size-[1.125rem]",
};

/** Class names for anything that should look like a button, such as a link in a server component. */
export function buttonClass({
  variant = "primary",
  size = "md",
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}) {
  return cn(BASE, VARIANTS[variant], SIZES[size], className);
}
