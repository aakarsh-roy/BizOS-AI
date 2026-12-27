"use client";

import { useState, type ComponentProps } from "react";
import { ConfirmDialog, Dialog } from "./dialog";

/** A dialog with a form. Escape, the backdrop and the close button ask first when `unsaved` is true. */
export function GuardedDialog({ unsaved, onOpenChange, ...props }: ComponentProps<typeof Dialog> & { unsaved: boolean }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Dialog {...props} onOpenChange={(open) => (!open && unsaved ? setAsking(true) : onOpenChange(open))} />
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Discard what you typed?"
        confirmLabel="Discard"
        onConfirm={() => onOpenChange(false)}
      >
        Your text was not added yet.
      </ConfirmDialog>
    </>
  );
}
