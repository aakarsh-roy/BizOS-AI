"use client";

import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

interface SecretDialogProps {
  secret: string | null;
  title: string;
  label: string;
  children: string;
  onClose: () => void;
}

/** Shows a secret the server gives out only once. */
export function SecretDialog({ secret, title, label, children, onClose }: SecretDialogProps) {
  return (
    <Dialog
      open={secret !== null}
      onOpenChange={onClose}
      title={title}
      footer={
        <Button variant="secondary" onClick={onClose}>
          I have saved it
        </Button>
      }
    >
      <div className="grid gap-4">
        <p className="text-sm text-muted">{children}</p>
        <Field label={label} hint="You can't see it again after you close this window.">
          <Input readOnly value={secret ?? ""} onFocus={(event) => event.target.select()} className="font-mono" />
        </Field>
        <CopyButton text={secret ?? ""} label="Copy" variant="primary" className="justify-self-start" />
      </div>
    </Dialog>
  );
}
