import { ChevronDown } from "lucide-react";
import { Panel } from "@/components/ui/card";

const GUIDES = [
  {
    name: "WordPress",
    steps: [
      "Install a plugin that adds code to the footer, such as WPCode.",
      "Open its “Header & Footer” page and paste the code in the Footer box.",
      "Save, then clear your cache if you use a cache plugin.",
    ],
  },
  {
    name: "Shopify",
    steps: [
      "Go to Online Store, then Themes, and choose Edit code from the menu of your theme.",
      "Open theme.liquid and paste the code just before </body>.",
      "Save.",
    ],
  },
  {
    name: "Wix",
    steps: [
      "Go to Settings, then Custom Code, and add a new code. This needs a paid Wix plan with your own domain.",
      "Paste the code, choose All pages and Body - end.",
      "Apply.",
    ],
  },
  {
    name: "Webflow",
    steps: [
      "Open Site settings, then Custom code.",
      "Paste the code in the Footer code box and save.",
      "Publish your site.",
    ],
  },
  {
    name: "Any other website",
    steps: ["Paste the code just before </body> in the template that every page shares.", "Upload or publish the change."],
  },
];

export function InstallGuide() {
  return (
    <Panel title="Where to paste it" flush>
      {GUIDES.map((guide) => (
        <details key={guide.name} name="install-guide" className="group border-b border-line last:border-0">
          <summary className="flex h-12 items-center justify-between px-4 text-sm font-semibold hover:bg-hover focus-visible:-outline-offset-2 sm:px-5 [&::-webkit-details-marker]:hidden">
            {guide.name}
            <ChevronDown aria-hidden="true" className="size-4 text-muted transition-transform group-open:rotate-180" />
          </summary>
          <ol className="grid list-decimal gap-1.5 pr-4 pb-4 pl-9 text-sm text-muted sm:pl-10">
            {guide.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </details>
      ))}
    </Panel>
  );
}
