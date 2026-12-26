import { Lock } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";

/** For a page the person can reach by its address but may not use. */
export function NoAccess({ children }: { children?: string }) {
  return (
    <Card>
      <EmptyState
        icon={<Lock />}
        title="Your role doesn't include this page"
        action={
          <ButtonLink href="/overview" variant="secondary">
            Go to the overview
          </ButtonLink>
        }
      >
        {children ?? "Ask the owner of this workspace if you need it."}
      </EmptyState>
    </Card>
  );
}
