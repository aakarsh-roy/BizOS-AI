import { AlertTriangle, CheckCircle2, Hand, Info } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TONES = {
  info: { icon: Info, box: "border-info-line bg-info-soft", mark: "text-info" },
  success: { icon: CheckCircle2, box: "border-success-line bg-success-soft", mark: "text-success" },
  danger: { icon: AlertTriangle, box: "border-danger-line bg-danger-soft", mark: "text-danger" },
  attention: { icon: Hand, box: "border-attention-line bg-attention-soft", mark: "text-attention-text" },
};

interface NoticeProps {
  /** `attention` is only for "a person is needed". */
  tone?: keyof typeof TONES;
  title?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}

/** A message inside the page. Danger notices are announced at once. */
export function Notice({ tone = "info", title, actions, className, children }: NoticeProps) {
  const { icon: Icon, box, mark } = TONES[tone];
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex flex-wrap items-start gap-x-4 gap-y-3 rounded-md border px-3.5 py-3 text-sm", box, className)}
    >
      <div className="flex min-w-0 flex-1 basis-60 gap-2.5">
        <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", mark)} />
        <div className="min-w-0">
          {title && <p className="font-semibold text-ink">{title}</p>}
          {children && <div className="text-ink/85">{children}</div>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
