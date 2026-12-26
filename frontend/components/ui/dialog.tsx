"use client";

import { X } from "lucide-react";
import { Dialog as Radix } from "radix-ui";
import { useState, type ReactNode } from "react";
import { errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button, IconButton } from "./button";
import { Field } from "./field";
import { Input } from "./input";
import { Notice } from "./notice";

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
  children?: ReactNode;
}

/** Dismissing a toast must not also close the dialog under it. */
function keepOpenForToasts(event: { target: EventTarget | null; preventDefault: () => void }) {
  if (event.target instanceof Element && event.target.closest("[data-toasts]")) event.preventDefault();
}

const OVERLAY = "fixed inset-0 z-50 bg-overlay data-[state=open]:animate-fade";

function Header({ title, description }: { title: string; description?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line py-3.5 pr-2.5 pl-5">
      <div className="min-w-0 pt-0.5">
        <Radix.Title className="text-lg font-semibold">{title}</Radix.Title>
        {description && <Radix.Description className="mt-0.5 text-sm text-muted">{description}</Radix.Description>}
      </div>
      <Radix.Close asChild>
        <IconButton label="Close" size="sm">
          <X />
        </IconButton>
      </Radix.Close>
    </div>
  );
}

/** A focused task on top of the page. On phones it opens from the bottom edge. */
export function Dialog({ open, onOpenChange, title, description, footer, size = "md", children }: DialogProps) {
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Overlay className={OVERLAY} />
        <Radix.Content
          onInteractOutside={keepOpenForToasts}
          {...(description ? {} : { "aria-describedby": undefined })}
          className={cn(
            "fixed z-50 flex max-h-[92dvh] w-full flex-col overflow-hidden border border-line bg-raised shadow-float outline-none",
            "inset-x-0 bottom-0 rounded-t-xl max-sm:animate-sheet-bottom",
            "sm:inset-x-auto sm:top-[12vh] sm:bottom-auto sm:left-1/2 sm:max-h-[80vh] sm:-translate-x-1/2 sm:animate-fade sm:rounded-lg",
            { sm: "sm:max-w-md", md: "sm:max-w-lg", lg: "sm:max-w-2xl" }[size],
          )}
        >
          <Header title={title} description={description} />
          {children && <div className="min-h-0 overflow-y-auto p-5">{children}</div>}
          {footer && (
            <div className="flex flex-col-reverse gap-2 border-t border-line px-5 py-3.5 sm:flex-row sm:justify-end">
              {footer}
            </div>
          )}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

interface SheetProps extends Omit<DialogProps, "size"> {
  side?: "left" | "right";
  /** Hides the visible title when the content already shows it. */
  bare?: boolean;
}

/** A panel from the side: record details on the right, phone navigation on the left. */
export function Sheet({ open, onOpenChange, title, description, footer, side = "right", bare, children }: SheetProps) {
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Overlay className={OVERLAY} />
        <Radix.Content
          onInteractOutside={keepOpenForToasts}
          {...(description ? {} : { "aria-describedby": undefined })}
          className={cn(
            "fixed inset-y-0 z-50 flex flex-col bg-raised shadow-float outline-none",
            side === "right"
              ? "right-0 w-full border-l border-line data-[state=open]:animate-sheet-right sm:max-w-lg"
              : "left-0 w-[min(18rem,85vw)] border-r border-line data-[state=open]:animate-sheet-left",
          )}
        >
          {bare ? (
            <Radix.Title className="sr-only">{title}</Radix.Title>
          ) : (
            <Header title={title} description={description} />
          )}
          <div className={cn("min-h-0 flex-1 overflow-y-auto", !bare && "p-5")}>{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3.5">{footer}</div>}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Say exactly what is lost and whether it can be undone. */
  children: ReactNode;
  /** The verb, such as "Delete lead". */
  confirmLabel: string;
  tone?: "danger" | "primary";
  /** For severe actions: the person must type this text first. */
  typeToConfirm?: string;
  /** The dialog closes when this resolves and shows the error when it fails. */
  onConfirm: () => Promise<unknown> | void;
}

export function ConfirmDialog(props: ConfirmDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange} title={props.title} size="sm">
      {/* Mounted only while open, so typed text and errors never carry over. */}
      <ConfirmBody {...props} />
    </Dialog>
  );
}

function ConfirmBody({ onOpenChange, children, confirmLabel, tone = "danger", typeToConfirm, onConfirm }: ConfirmDialogProps) {
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setPending(true);
    setError(null);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (failure) {
      setError(errorMessage(failure));
      setPending(false);
    }
  };

  return (
    <div className="grid gap-4">
      <div className="text-sm text-muted">{children}</div>
      {typeToConfirm && (
        <Field label={`Type "${typeToConfirm}" to confirm`}>
          <Input value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" />
        </Field>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button
          variant={tone}
          loading={pending}
          disabled={Boolean(typeToConfirm) && typed.trim() !== typeToConfirm}
          onClick={confirm}
        >
          {confirmLabel}
        </Button>
      </div>
    </div>
  );
}
