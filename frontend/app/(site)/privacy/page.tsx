import type { Metadata } from "next";
import { LegalContact, LegalPage } from "@/components/marketing/legal-page";
import { getBrand } from "@/lib/brand";

export const metadata: Metadata = { title: "Privacy policy" };

export default function PrivacyPage() {
  const { name, supportEmail } = getBrand();
  return (
    <LegalPage title="Privacy policy">
      <p>
        This page explains what {name} stores about you, why, and what you can ask us to do with it. “Customer” means a
        business that uses {name}. “Visitor” means a person who chats on a customer&apos;s website.
      </p>
      <h2>If you have an account</h2>
      <p>We store your name, email address, password in a form that can&apos;t be read back, and your workspace settings.</p>
      <p>
        We also store what you add for your chatbot: pages read from your website, files you upload and answers you type.
        They are used only for your own chatbot.
      </p>
      <h2>If you chat with a chatbot</h2>
      <ul>
        <li>Your messages, the answers you received and the page you wrote from.</li>
        <li>Your name, email address and phone number, if you choose to give them.</li>
        <li>A random identifier in your browser, so the chat is still there when you come back.</li>
      </ul>
      <p>
        The business whose website you visited decides how this is used. We handle it on their behalf. For most questions,
        contact them first.
      </p>
      <h2>Cookies</h2>
      <p>
        We use cookies to keep you logged in and to remember light or dark mode. We don&apos;t use advertising cookies.
      </p>
      <h2>Services that help us</h2>
      <p>
        To write an answer, the question and matching passages from the customer&apos;s content may be sent to an AI
        provider. We also use providers for hosting, email and payments. The full list of providers and the countries they
        work in must be added here during legal review.
      </p>
      <h2>How long we keep data</h2>
      <p>
        Customers choose how long conversations are kept and can delete them at any time. When a workspace is deleted, its
        content, conversations and contacts are deleted too.
      </p>
      <h2>Your choices</h2>
      <p>
        Visitors can delete their chat from the chat window, or ask the business for a copy or deletion. Account holders
        can change or delete their data in Settings.
      </p>
      <h2>Contact</h2>
      <LegalContact email={supportEmail} />
    </LegalPage>
  );
}
