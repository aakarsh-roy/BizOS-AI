"use client";

import { ArrowRight } from "lucide-react";
import { useRef, useState } from "react";
import { BotPreview } from "@/components/chat/bot-preview";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ColorField } from "@/components/ui/color-field";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { ErrorState, SkeletonRows } from "@/components/ui/states";
import { useAction } from "@/hooks/use-action";
import { useApi } from "@/hooks/use-api";
import { api } from "@/lib/api";
import type { Chatbot, ChatbotResponse } from "@/types";
import { StepLayout } from "./step-layout";

export function LookStep({ onNext }: { onNext: () => void }) {
  const { data, error, reload } = useApi<ChatbotResponse>("/chatbot", { revalidateOnFocus: false });
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <SkeletonRows />;
  return <LookForm chatbot={data.chatbot} onNext={onNext} onSaved={reload} />;
}

function LookForm({ chatbot, onNext, onSaved }: { chatbot: Chatbot; onNext: () => void; onSaved: () => void }) {
  const [name, setName] = useState(chatbot.name);
  const [welcome, setWelcome] = useState(chatbot.welcome_message);
  const [color, setColor] = useState(chatbot.appearance.color);
  const [checked, setChecked] = useState(false);
  const form = useRef<HTMLDivElement>(null);
  const save = useAction(
    () =>
      api.put<ChatbotResponse>("/chatbot", {
        name: name.trim(),
        welcome_message: welcome.trim(),
        appearance: { color },
      }),
    {
      onSuccess: () => {
        onSaved();
        onNext();
      },
    },
  );
  const nameError = checked && !name.trim() ? "Give your chatbot a name" : null;
  const welcomeError = checked && !welcome.trim() ? "Write a short welcome" : null;

  const submit = () => {
    setChecked(true);
    if (name.trim() && welcome.trim()) return void save.run();
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());
  };

  return (
    <StepLayout
      title="Make it look like yours"
      description="Visitors see this on your website. The preview changes as you type."
      actions={
        <>
          <Button size="lg" loading={save.pending} onClick={submit}>
            Save and continue <ArrowRight aria-hidden="true" />
          </Button>
          <Button size="lg" variant="ghost" onClick={onNext}>
            Skip
          </Button>
        </>
      }
    >
      <div className="grid items-start gap-6 md:grid-cols-2 lg:gap-10">
        <div ref={form} className="grid gap-5">
          <Field label="Name" hint="A person's name or your shop's name both work." error={nameError}>
            <Input value={name} maxLength={50} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label="Welcome message" error={welcomeError}>
            <Textarea rows={3} value={welcome} maxLength={500} onChange={(event) => setWelcome(event.target.value)} />
          </Field>
          <ColorField label="Colour" value={color} onChange={setColor} />
        </div>
        <Card className="bg-sunken p-4 sm:p-6">
          <p className="sr-only">Preview of the chat window</p>
          <BotPreview
            className="mx-auto max-w-sm"
            chatbot={{ ...chatbot, name, welcome_message: welcome, appearance: { ...chatbot.appearance, color } }}
          />
        </Card>
      </div>
    </StepLayout>
  );
}
