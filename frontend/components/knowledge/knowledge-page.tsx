"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { useSWRConfig } from "swr";
import { useSession } from "@/components/app/session";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import { useApi } from "@/hooks/use-api";
import { useQueryTab } from "@/hooks/use-query-tab";
import type { KnowledgeGap, Paginated } from "@/types";
import { AddKnowledge } from "./add-knowledge";
import { GapList } from "./gap-list";
import { SourceList } from "./source-list";

const TABS = ["sources", "gaps"] as const;

export function KnowledgePage() {
  const { can } = useSession();
  const [tab, setTab] = useQueryTab(TABS);
  const [adding, setAdding] = useState(false);
  const [page, setPage] = useState(1);
  const gaps = useApi<Paginated<KnowledgeGap>>("/knowledge/gaps", { params: { page } });
  const { mutate } = useSWRConfig();
  const reloadSources = () => void mutate((key) => Array.isArray(key) && key[0] === "/knowledge/sources");
  const open = gaps.data?.total ?? 0;

  return (
    <>
      <PageHeader
        title="Knowledge"
        description="The pages, files and answers your chatbot learns from."
        actions={
          can("edit_knowledge") && (
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" /> Add knowledge
            </Button>
          )
        }
      />
      <Tabs
        label="Knowledge"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "sources", label: "What it knows" },
          {
            value: "gaps",
            label: (
              <>
                Unanswered questions
                {open > 0 && <span className="tnum font-normal text-muted">{open}</span>}
              </>
            ),
          },
        ]}
      >
        <TabPanel value="sources">
          <SourceList onAdd={() => setAdding(true)} />
        </TabPanel>
        <TabPanel value="gaps">
          <GapList gaps={gaps} onPage={setPage} />
        </TabPanel>
      </Tabs>
      <AddKnowledge open={adding} onOpenChange={setAdding} onAdded={reloadSources} />
    </>
  );
}
