import { ApiError } from "./api";
import { h, icon } from "./dom";
import type { Strings } from "./i18n";
import type { ContactDetails } from "./types";

interface FormOptions {
  t: Strings;
  id: string;
  intro: string;
  message: string;
  submit(details: ContactDetails): Promise<void>;
  close(): void;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/;

export function contactForm({ t, id, intro, message, submit, close }: FormOptions): HTMLFormElement {
  const fields = {
    name: h("input", { name: "name", autocomplete: "name", maxlength: 120 }),
    email: h("input", { name: "email", type: "email", inputmode: "email", autocomplete: "email", maxlength: 254 }),
    phone: h("input", { name: "phone", type: "tel", autocomplete: "tel", maxlength: 32 }),
    message: h("textarea", { name: "message", rows: 3, maxlength: 2000 }),
  };
  const labels = { name: t.name, email: t.email, phone: t.phone, message: t.message };
  type Name = keyof typeof fields;
  const names = Object.keys(fields) as Name[];
  fields.message.value = message;

  const problems = {} as Record<Name, HTMLElement>;
  const rows = names.map((n) => {
    problems[n] = h("p", { class: "problem", id: `${id}-${n}`, hidden: true });
    fields[n].setAttribute("aria-describedby", `${id}-${n}`);
    if (n !== "phone") fields[n].setAttribute("aria-required", "true");
    fields[n].addEventListener("input", () => mark(n));
    return h("div", { class: "field" }, h("label", {}, h("span", {}, labels[n]), fields[n]), problems[n]);
  });
  const general = h("p", { class: "problem", role: "alert", hidden: true });
  const button = h("button", { class: "btn primary wide", type: "submit" }, t.submit);

  function mark(n: Name, text = "") {
    problems[n].textContent = text;
    problems[n].hidden = !text;
    if (text) fields[n].setAttribute("aria-invalid", "true");
    else fields[n].removeAttribute("aria-invalid");
  }
  function show(errors: Partial<Record<Name, string>>) {
    names.forEach((n) => mark(n, errors[n]));
    const first = names.find((n) => errors[n]);
    if (first) fields[first].focus();
    return !!first;
  }

  let sending = false;
  const form = h(
    "form",
    {
      class: "card",
      novalidate: true,
      "aria-labelledby": `${id}-title`,
      onsubmit: async (e: Event) => {
        e.preventDefault();
        if (sending) return;
        const value = (n: Name) => fields[n].value.trim();
        const invalid = show({
          name: value("name") ? "" : t.needName,
          email: EMAIL.test(value("email")) ? "" : t.needEmail,
          message: value("message") ? "" : t.needMessage,
        });
        if (invalid) return;
        sending = true;
        button.textContent = t.sending;
        general.hidden = true;
        try {
          await submit({
            name: value("name"),
            email: value("email"),
            message: value("message"),
            ...(value("phone") ? { phone: value("phone") } : {}),
          });
        } catch (error) {
          const known = error instanceof ApiError ? error : null;
          if (!show((known?.fields ?? {}) as Partial<Record<Name, string>>)) {
            general.textContent =
              known?.status === 429 ? t.tooMany : known && known.status < 500 && known.message ? known.message : t.actionFailed;
            general.hidden = false;
          }
        }
        sending = false;
        button.textContent = t.submit;
      },
    },
    h("h3", { id: `${id}-title` }, t.leaveMessage),
    intro && h("p", {}, intro),
    ...rows,
    general,
    button,
    h("button", { class: "icon", type: "button", "aria-label": t.dismiss, onclick: close }, icon("close", 18)),
  );
  return form;
}
