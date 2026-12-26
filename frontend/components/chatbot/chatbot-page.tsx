"use client";

import { Eye } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "@/components/app/session";
import { BotPreview } from "@/components/chat/bot-preview";
import { TestChat } from "@/components/chat/test-chat";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SegmentedControl, Switch } from "@/components/ui/choice";
import { ConfirmDialog, Sheet } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorState, Skeleton } from "@/components/ui/states";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/hooks/use-api";
import { useLeaveGuard } from "@/hooks/use-leave-guard";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useQueryTab } from "@/hooks/use-query-tab";
import { api, ApiError, errorMessage } from "@/lib/api";
import { changedPart, cleanDraft, draftProblems, type ChatbotDraft } from "@/lib/chatbot-draft";
import { planIncludes } from "@/lib/plan-features";
import type { Chatbot, ChatbotResponse, PublicBrand } from "@/types";
import {
  ActionsSection,
  BrandLineSection,
  ConsentSection,
  GreetingSection,
  HoursSection,
  IdentitySection,
  InstructionsSection,
  LinksSection,
  LookSection,
  OriginsSection,
  QuestionsSection,
} from "./sections";

const TABS = ["look", "answers", "contact", "website"] as const;
type Tab = (typeof TABS)[number];

/** The tab that shows a setting, so a problem can be brought into view. */
const TAB_OF: Record<string, Tab> = {
  instructions: "answers",
  actions: "answers",
  hours: "contact",
  whatsapp_number: "contact",
  booking_url: "contact",
  allowed_origins: "website",
  consent: "website",
  show_powered_by: "website",
};
const tabOf = (field: string): Tab => TAB_OF[field.split(".")[0]] ?? "look";

function toDraft(chatbot: Chatbot): ChatbotDraft {
  // The list of fields is explicit: public_id and updated_at are not settings.
  const { public_id, updated_at, ...draft } = chatbot;
  void public_id;
  void updated_at;
  return draft;
}

export function ChatbotPage() {
  const { data, error, mutate, reload } = useApi<ChatbotResponse>("/chatbot", { revalidateOnFocus: false });
  return (
    <>
      {error && !data ? (
        <>
          <PageHeader title="Chatbot" />
          <Card>
            <ErrorState error={error} onRetry={reload} />
          </Card>
        </>
      ) : !data ? (
        <div role="status">
          <span className="sr-only">Loading</span>
          <PageHeader title="Chatbot" description="How your chatbot looks, sounds and behaves." />
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <Skeleton className="h-96 rounded-lg" />
            <Skeleton className="h-96 rounded-lg max-lg:hidden" />
          </div>
        </div>
      ) : (
        <Editor data={data} onSaved={(change) => void mutate((current) => current && change(current), { revalidate: false })} />
      )}
    </>
  );
}

function Editor({ data, onSaved }: { data: ChatbotResponse; onSaved: (change: (current: ChatbotResponse) => ChatbotResponse) => void }) {
  const { workspace, can } = useSession();
  const toast = useToast();
  const editable = can("edit_chatbot");
  const [tab, setTab] = useQueryTab(TABS);
  const [draft, setDraft] = useState(() => toDraft(data.chatbot));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const form = useRef<HTMLDivElement>(null);
  const wide = useMediaQuery("(min-width: 1024px)");

  const saved = useMemo(() => toDraft(data.chatbot), [data.chatbot]);
  const changes = useMemo(() => changedPart(saved, cleanDraft(draft, saved)), [saved, draft]);
  const dirty = editable && Object.keys(changes).length > 0;
  const guard = useLeaveGuard(dirty);

  const set = (change: Partial<ChatbotDraft>) => {
    setDraft((current) => ({ ...current, ...change }));
    // A corrected setting loses its message. Others keep theirs.
    const touched = Object.keys(change);
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !touched.includes(key.split(".")[0]))));
  };

  // Opens the tab with the first problem and moves there. The tab may take a moment
  // to change, so this looks after every render until the field exists.
  const seeking = useRef(false);
  useEffect(() => {
    if (!seeking.current) return;
    const field = form.current?.querySelector<HTMLElement>("[aria-invalid='true']");
    if (!field) return;
    seeking.current = false;
    field.focus();
  });
  const showProblems = (problems: Record<string, string>) => {
    seeking.current = true;
    setErrors(problems);
    const fields = Object.keys(problems);
    if (!fields.some((field) => tabOf(field) === tab)) setTab(tabOf(fields[0]));
  };

  const save = async () => {
    const problems = draftProblems(draft);
    if (Object.keys(problems).length > 0) return showProblems(problems);
    setSaving(true);
    setFailure(null);
    try {
      const next = await api.put<ChatbotResponse>("/chatbot", changes);
      onSaved(() => next);
      // Something typed while saving stays, as a new unsaved change.
      setDraft((current) => (current === draft ? toDraft(next.chatbot) : current));
      setErrors({});
      toast.success("Saved. Your website shows it from the next visit.");
    } catch (error) {
      const fields = error instanceof ApiError ? error.fields : {};
      // A problem with one time of a day is shown on the day.
      const byRow = Object.fromEntries(
        Object.entries(fields).map(([key, text]) => [key.replace(/^(hours\.days\.\w+)\..+$/, "$1"), text]),
      );
      if (Object.keys(byRow).length > 0) showProblems(byRow);
      else setFailure(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    setDraft(saved);
    setErrors({});
    setFailure(null);
  };

  // Stored at once by its own call, so both sides take it over.
  const setLogo = (logo_url: string | null) => {
    onSaved((current) => ({
      ...current,
      chatbot: { ...current.chatbot, appearance: { ...current.chatbot.appearance, logo_url } },
    }));
    setDraft((current) => ({ ...current, appearance: { ...current.appearance, logo_url } }));
  };

  const { data: brand } = useApi<PublicBrand>("/public/brand", { revalidateOnFocus: false });
  const poweredText = brand?.powered_by_text ?? "Powered by";
  const canHide = planIncludes(workspace, "hide_brand");
  const showBrand = draft.show_powered_by || !canHide;
  const preview = (
    <PreviewPanel
      draft={draft}
      saved={data.chatbot}
      dirty={dirty}
      poweredBy={showBrand && brand?.powered_by_text ? { text: poweredText, url: brand.powered_by_url ?? "" } : null}
    />
  );
  const props = { draft, set, errors };
  const problemCount = Object.keys(errors).length;

  return (
    <>
      <PageHeader
        title="Chatbot"
        description="How your chatbot looks, sounds and behaves."
        actions={
          !wide && (
            <Button variant="secondary" onClick={() => setPreviewOpen(true)}>
              <Eye aria-hidden="true" /> Preview and test
            </Button>
          )
        }
      />
      <div className="mb-6 grid gap-3 empty:hidden">
        {data.engine.mode === "basic" && (
          <Notice title="Basic answers are on">
            Answers are short passages from your own knowledge. Once the person who installed this app connects an AI key, answers read
            naturally and follow your tone and instructions.
          </Notice>
        )}
        {!editable && <Notice>You can look at these settings. An admin or the owner can change them.</Notice>}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_25rem] xl:gap-8">
        {/* The margin keeps a focused field clear of the save bar. */}
        <div ref={form} className="min-w-0 [&_:is(input,select,textarea)]:scroll-mb-32">
          <Tabs
            label="Chatbot settings"
            value={tab}
            onChange={setTab}
            tabs={[
              { value: "look", label: "Look and voice" },
              { value: "answers", label: "Answers" },
              { value: "contact", label: "Contact" },
              { value: "website", label: "Website" },
            ]}
          >
            <fieldset disabled={!editable} className="min-w-0">
              <legend className="sr-only">Settings</legend>
              <TabPanel value="look" className="grid gap-6">
                <IdentitySection {...props} />
                <LookSection {...props} onLogo={setLogo} />
                <QuestionsSection {...props} />
                <GreetingSection {...props} />
              </TabPanel>
              <TabPanel value="answers" className="grid gap-6">
                <InstructionsSection {...props} />
                <ActionsSection {...props} />
              </TabPanel>
              <TabPanel value="contact" className="grid gap-6">
                <HoursSection {...props} timezone={workspace.timezone} />
                <LinksSection {...props} />
              </TabPanel>
              <TabPanel value="website" className="grid gap-6">
                <OriginsSection {...props} />
                <ConsentSection {...props} />
                <BrandLineSection {...props} text={poweredText} canHide={canHide} />
              </TabPanel>
            </fieldset>
          </Tabs>
          {dirty && (
            <div
              role="region"
              aria-label="Unsaved changes"
              className="sticky bottom-18 z-20 mt-6 animate-pop rounded-md border border-line bg-raised px-4 py-3 shadow-float lg:bottom-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
                <p role="status" className={problemCount || failure ? "text-sm text-danger" : "text-sm font-medium"}>
                  {failure ?? (problemCount ? "Not saved yet. Please check the marked fields." : "You have unsaved changes")}
                </p>
                <div className="flex gap-2 max-sm:w-full max-sm:*:flex-1">
                  <Button variant="secondary" disabled={saving} onClick={discard}>
                    Discard
                  </Button>
                  <Button loading={saving} onClick={() => void save()}>
                    Save changes
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
        {wide && <aside aria-label="Preview and test" className="sticky top-20">{preview}</aside>}
      </div>

      {!wide && (
        <Sheet open={previewOpen} onOpenChange={setPreviewOpen} title="Preview and test">
          {preview}
        </Sheet>
      )}
      <ConfirmDialog
        open={guard.asking}
        onOpenChange={guard.stay}
        title="Leave without saving?"
        confirmLabel="Leave without saving"
        onConfirm={guard.confirm}
      >
        Your changes to the chatbot are not saved yet and would be lost.
      </ConfirmDialog>
    </>
  );
}

interface PreviewPanelProps {
  draft: ChatbotDraft;
  saved: Chatbot;
  dirty: boolean;
  poweredBy: { text: string; url: string } | null;
}

function PreviewPanel({ draft, saved, dirty, poweredBy }: PreviewPanelProps) {
  const [view, setView] = useState<"preview" | "test">("preview");
  const [away, setAway] = useState(false);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <SegmentedControl
        legend="Preview or test"
        value={view}
        onChange={setView}
        options={[
          { value: "preview", label: "Preview" },
          { value: "test", label: "Test it" },
        ]}
        className="justify-self-start"
      />
      {view === "preview" ? (
        <>
          <BotPreview chatbot={draft} poweredBy={poweredBy} away={away && draft.hours.enabled} controls />
          {draft.hours.enabled && (
            <Switch label="Show it as when you are closed" checked={away} onChange={(event) => setAway(event.target.checked)} />
          )}
          <p className="text-sm text-muted">This is the real chat window with sample replies. It follows your changes before you save.</p>
        </>
      ) : (
        <>
          <TestChat chatbot={saved} className="h-[min(36rem,calc(100dvh-16rem))] min-h-96" />
          <p className="text-sm text-muted">
            {dirty
              ? "Answers use your saved settings. Save your changes first to test them."
              : "Real answers from your knowledge. Only you see this chat, and it does not appear in the inbox."}
          </p>
        </>
      )}
    </div>
  );
}
