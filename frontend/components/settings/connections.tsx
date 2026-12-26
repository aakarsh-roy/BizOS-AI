"use client";

import { useSession } from "@/components/app/session";
import { Problem } from "@/components/app/problem";
import { PageHeader } from "@/components/ui/page-header";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import { useQueryTab } from "@/hooks/use-query-tab";
import { planIncludes } from "@/lib/plan-features";
import { ApiKeys } from "./api-keys";
import { Webhooks } from "./webhooks";

const TABS = ["events", "keys"] as const;

export function ConnectionSettings() {
  const { workspace } = useSession();
  const [tab, setTab] = useQueryTab(TABS);
  const allowed = planIncludes(workspace.plan, "integrations");
  return (
    <>
      <PageHeader title="Connections" description="Link your chatbot with the other tools you use." />
      {!allowed && <Problem limit message="Connecting other tools is part of a higher plan." className="mb-6" />}
      <Tabs
        label="Connections"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "events", label: "Send events" },
          { value: "keys", label: "API keys" },
        ]}
      >
        <TabPanel value="events">
          <Webhooks allowed={allowed} />
        </TabPanel>
        <TabPanel value="keys">
          <ApiKeys allowed={allowed} />
        </TabPanel>
      </Tabs>
    </>
  );
}
