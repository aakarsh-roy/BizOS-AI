import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { buttonClass, type ButtonSize, type ButtonVariant } from "./button-styles";
import { Spinner } from "./spinner";

interface Look {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

type ButtonProps = ComponentProps<"button"> & Look & { loading?: boolean };

export function Button({ variant, size, loading, disabled, className, children, onClick, type = "button", ...props }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      // Not the disabled attribute: that would drop keyboard focus from the button in the middle of the work.
      aria-disabled={loading || undefined}
      aria-busy={loading || undefined}
      className={buttonClass({ variant, size, className })}
      {...props}
      onClick={loading ? (event) => event.preventDefault() : onClick}
    >
      {loading && (
        <span className="absolute inset-0 grid place-items-center">
          <Spinner />
        </span>
      )}
      <span className={cn("inline-flex items-center gap-2", loading && "opacity-0")}>{children}</span>
    </button>
  );
}

/** Navigation that looks like a button. */
export function ButtonLink({ variant, size, className, ...props }: ComponentProps<typeof Link> & Look) {
  return <Link className={buttonClass({ variant, size, className })} {...props} />;
}

type IconButtonProps = Omit<ComponentProps<"button">, "aria-label"> & {
  label: string;
  size?: "sm" | "md";
  variant?: "ghost" | "secondary";
  children: ReactNode;
};

/** A button with only an icon. `label` is required and read by screen readers. */
export function IconButton({ label, size = "md", variant = "ghost", className, type = "button", ...props }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={buttonClass({
        variant,
        className: cn("p-0", size === "sm" ? "size-8 [&_svg]:size-4" : "size-10 [&_svg]:size-5", className),
      })}
      {...props}
    />
  );
}
