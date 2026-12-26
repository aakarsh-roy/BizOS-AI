import type { Metadata } from "next";
import { LegalContact, LegalPage } from "@/components/marketing/legal-page";
import { getBrand } from "@/lib/brand";

export const metadata: Metadata = { title: "Terms of service" };

export default function TermsPage() {
  const { name, supportEmail } = getBrand();
  return (
    <LegalPage title="Terms of service">
      <p>These terms apply when you create an account with {name} or put its chatbot on your website.</p>
      <h2>Your account</h2>
      <p>
        Give correct details, keep your password to yourself and tell us if someone else has used your account. You are
        responsible for the people you invite.
      </p>
      <h2>Your content</h2>
      <p>
        Your website text, files, answers and conversations stay yours. You allow us to store and process them to run your
        chatbot. Only add content you have the right to use.
      </p>
      <h2>AI answers</h2>
      <p>
        Answers are written by software from the content you provide. They can be wrong or incomplete. Test your chatbot
        before you publish it, and don&apos;t rely on it for medical, legal, financial or safety advice.
      </p>
      <h2>Fair use</h2>
      <ul>
        <li>Don&apos;t use the service to break the law, mislead people or send spam.</li>
        <li>Don&apos;t try to reach other customers&apos; data or overload the service.</li>
        <li>Tell your visitors that they are chatting with an AI assistant.</li>
      </ul>
      <h2>Plans and payment</h2>
      <p>
        Each plan includes a number of AI replies a month. When they are used up, the chat takes messages until the next
        month or until you change your plan. Refund and tax terms must be added here during legal review.
      </p>
      <h2>Ending</h2>
      <p>
        You can cancel or delete your workspace in Settings at any time. We may suspend an account that breaks these terms
        and will tell you why.
      </p>
      <h2>Liability and law</h2>
      <p>Limits of liability and the governing law must be added here during legal review.</p>
      <h2>Contact</h2>
      <LegalContact email={supportEmail} />
    </LegalPage>
  );
}
