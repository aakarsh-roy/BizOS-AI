import css from "widget-styles";
import type { Transport } from "./api";
import { Chat, type Message } from "./chat";
import { palette } from "./color";
import { webUrl } from "./config";
import { button, external, h, icon } from "./dom";
import { contactForm } from "./form";
import { fill, type Strings } from "./i18n";
import { renderMarkdown } from "./markdown";
import { addStyles, lockScroll, shieldHost } from "./page";
import { fingerprint, type SafeStore } from "./storage";
import type { Citation, FormReason, SessionResponse, WidgetConfig } from "./types";

const MAX_MESSAGE = 2000;
const COUNTER_FROM = 1800;
const RENDER_EVERY = 60;
const FOCUSABLE = "button:not(:disabled), a[href], input, textarea, [tabindex='0']";

export interface WidgetOptions {
  config: WidgetConfig;
  transport: Transport;
  t: Strings;
  lang: string;
  store: SafeStore;
  tab: SafeStore;
  /** Render inside a container (dashboard preview) instead of floating over the page. */
  inline?: boolean;
  onEvent(name: string, data?: Record<string, unknown>): void;
}

let instances = 0;

export class Widget {
  readonly host = document.createElement("div");
  readonly chat: Chat;
  isOpen = false;

  private _config: WidgetConfig;
  private _t: Strings;
  private _id = `bz${++instances}`;
  private _root: HTMLElement;
  private _shadow: ShadowRoot;
  private _dock = h("div", { class: "dock" });
  private _launcher: HTMLButtonElement;
  private _badge = h("span", { class: "badge", hidden: true, "aria-hidden": "true" });
  private _live = h("div", { class: "sr", "aria-live": "polite", "aria-atomic": "true" });
  private _greeting: HTMLElement | null = null;
  private _greetingTimer?: ReturnType<typeof setTimeout>;

  // Built when the panel is first opened.
  private _panel: HTMLElement | null = null;
  private _logo = h("div", { "aria-hidden": "true" });
  private _heading = h("h2", { id: `${this._id}-title` });
  private _subtitle = h("p");
  private _offline: HTMLElement;
  private _log!: HTMLElement;
  private _latest!: HTMLElement;
  private _welcome = h("div", { class: "msg bot" });
  private _suggest = h("div", { class: "suggest", role: "group" });
  private _form: HTMLFormElement | null = null;
  private _quick = h("div", { class: "quick" });
  private _consent = h("div", { class: "consent" });
  private _compose!: HTMLFormElement;
  private _input!: HTMLTextAreaElement;
  private _go!: HTMLButtonElement;
  private _counter = h("p", { class: "left-over", hidden: true });
  private _poweredBy = h("p", { class: "by" });
  private _menuButton!: HTMLButtonElement;
  private _menu: HTMLElement | null = null;
  private _veil: HTMLElement | null = null;

  private _nodes = new Map<string, { el: HTMLElement; at: number; timer?: ReturnType<typeof setTimeout> }>();
  private _unread = 0;
  private _lastStatus = "bot";
  private _stick = true;
  private _accepted = false;
  private _afterConsent: (() => void) | null = null;
  private _returnTo: HTMLElement | null = null;
  private _unlock: (() => void) | null = null;
  private _small = matchMedia("(max-width: 480px), (max-height: 480px)");
  private _dark = matchMedia("(prefers-color-scheme: dark)");
  private _touch = matchMedia("(pointer: coarse)");
  private _cleanups: (() => void)[] = [];

  constructor(private _o: WidgetOptions) {
    const t = (this._t = _o.t);
    this._config = _o.config;
    this._root = h("div", { class: "root", lang: _o.lang });
    this._shadow = this.host.attachShadow({ mode: "open" });
    this.host.setAttribute("data-bizchat", "");
    shieldHost(this.host, !!_o.inline);
    addStyles(this._shadow, css);

    this._offline = h("div", { class: "bar", role: "status" }, icon("alert", 16), t.offline);
    this._offline.hidden = navigator.onLine !== false || !!_o.inline;
    this._launcher = button({ class: "launcher", "aria-expanded": "false", onclick: () => this.toggle() });
    this._dock.append(this._launcher);
    this._root.append(this._dock, this._live);
    this._shadow.append(this._root);

    this.chat = new Chat(
      _o.transport,
      {
        list: () => this._renderList(),
        message: (m) => this._renderMessage(m),
        state: () => this._renderState(),
        form: (reason) => this._showForm(reason),
        incoming: (m) => this._incoming(m),
        event: (name, data) => {
          if (name === "message_sent") _o.transport.remember();
          _o.onEvent(name, data);
        },
        watching: () => this._watching(),
      },
      t,
      _o.tab,
    );

    // Typing must not trigger keyboard shortcuts of the host page.
    for (const type of ["keydown", "keyup", "keypress"]) this._root.addEventListener(type, (e) => e.stopPropagation());
    this._root.addEventListener("keydown", (e) => this._onKey(e));
    this._listen(this._dark, "change", () => this._applyTheme());
    if (!_o.inline) {
      this._listen(this._small, "change", () => this._applyMode());
      this._listen(document, "visibilitychange", () => {
        if (this._watching()) this._markSeen();
        this.chat.schedule(true);
      });
      this._listen(window, "online", () => {
        this._offline.hidden = true;
        this.chat.schedule(true);
      });
      this._listen(window, "offline", () => (this._offline.hidden = false));
      if (window.visualViewport) {
        this._listen(visualViewport!, "resize", () => this._fitViewport());
        this._listen(visualViewport!, "scroll", () => this._fitViewport());
      }
    }
    this.configure(this._config);
    this._renderLauncher();
  }

  private _listen(target: EventTarget, type: string, fn: () => void) {
    target.addEventListener(type, fn);
    this._cleanups.push(() => target.removeEventListener(type, fn));
  }

  // ---- Public ----

  start(session: SessionResponse) {
    this.chat.restore(session);
    const seen = this._o.store.get("seen");
    const from = this.chat.messages.findIndex((m) => m.id === seen);
    if (seen && from >= 0) this._setUnread(this.chat.messages.slice(from + 1).filter((m) => m.role === "agent").length);
    // Keep the panel open between pages, except where it would cover the page.
    if (this._o.tab.get("open") && !this._small.matches) this.open(false);
    else this._scheduleGreeting();
  }

  configure(config: WidgetConfig) {
    this._config = config;
    const { _t: t } = this;
    this._accepted = !config.consent.enabled || this._o.store.get("consent") === this._consentKey();
    this._applyTheme();
    this._root.classList.toggle("left", config.appearance.position === "left");
    this._root.classList.toggle("inline", !!this._o.inline);

    this._heading.textContent = config.name;
    this._renderLogo();
    this._welcome.replaceChildren(h("div", { class: "bubble" }, renderMarkdown(config.welcome_message, this._markdownLabels())));
    this._welcome.hidden = !config.welcome_message;
    this._suggest.setAttribute("aria-label", t.suggestions);
    this._suggest.replaceChildren(
      ...config.suggested_questions.map((q) => button({ onclick: () => this._submit(q) }, q)),
    );
    const by = config.powered_by;
    const site = webUrl(by?.url);
    this._poweredBy.hidden = !by;
    this._poweredBy.replaceChildren(
      by && (site ? external({ href: site }, "", by.text) : by.text) || "",
    );
    this._panel?.setAttribute("aria-label", fill(t.dialog, { name: config.name }));
    this._renderConsent();
    this._renderList();
    this._renderState();
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  open(focus = true) {
    if (this.isOpen) return;
    this._build();
    const active = document.activeElement as HTMLElement | null;
    this._returnTo = active && active !== document.body && active !== this.host ? active : this._launcher;
    this.isOpen = true;
    this._root.classList.add("open");
    this._hideGreeting();
    this._renderLauncher();
    this._applyMode();
    this._setUnread(0);
    this._markSeen();
    this._o.tab.set("open", "1");
    this._o.transport.remember();
    this._stick = true;
    this._scrollDown();
    if (focus) this._focusInside();
    // A person may have replied while nothing was polling.
    if (this.chat.conversationId && !this.chat.busy) this.chat.sync().catch(() => {}).finally(() => this.chat.schedule());
    this._o.onEvent("open");
  }

  close() {
    if (!this.isOpen) return;
    const focused = this._shadow.activeElement;
    this.isOpen = false;
    this._closeMenu();
    this._closeVeil();
    this._root.classList.remove("open");
    this._applyMode();
    this._renderLauncher();
    this._o.tab.remove("open");
    this.chat.schedule();
    if (focused) (this._returnTo?.isConnected ? this._returnTo : this._launcher).focus({ preventScroll: true });
    this._o.onEvent("close");
  }

  destroy() {
    clearTimeout(this._greetingTimer);
    this._cleanups.forEach((fn) => fn());
    this._nodes.forEach((n) => clearTimeout(n.timer));
    this.chat.dispose();
    this._unlock?.();
    this._unlock = null;
    this.isOpen = false;
    this.host.remove();
  }

  /** The host page may have moved our element, which resets scroll positions. */
  reattached() {
    if (this.isOpen) this._scrollDown();
  }

  // ---- Look ----

  private _applyTheme() {
    const { color, theme } = this._config.appearance;
    const dark = theme === "dark" || (theme === "auto" && this._dark.matches);
    const p = palette(color, dark);
    this._root.classList.toggle("dark", dark);
    const vars = {
      "--accent": p.accent, "--on-accent": p.onAccent, "--accent-hover": p.accentHover, "--accent-text": p.accentText, "--edge": p.edge,
    };
    for (const [k, v] of Object.entries(vars)) this._root.style.setProperty(k, v);
  }

  private _applyMode() {
    if (this._o.inline) return;
    const full = this._small.matches;
    this._root.classList.toggle("full", full);
    if (this._panel) {
      if (full) this._panel.setAttribute("aria-modal", "true");
      else this._panel.removeAttribute("aria-modal");
    }
    if (full && this.isOpen) this._unlock ??= lockScroll();
    else {
      this._unlock?.();
      this._unlock = null;
    }
    this._fitViewport();
  }

  /** Follow the visible area, so the on-screen keyboard never covers the input. */
  private _fitViewport() {
    const v = window.visualViewport;
    if (!v || !this._unlock || v.scale > 1.05) return;
    this._root.style.setProperty("--top", `${v.offsetTop}px`);
    this._root.style.setProperty("--height", `${v.height}px`);
    this._root.classList.toggle("typing", window.innerHeight - v.height > 120);
  }

  private _renderLogo() {
    const { appearance, name } = this._config;
    const letter = () => {
      this._logo.className = "logo";
      this._logo.replaceChildren(h("b", {}, [...name][0].toUpperCase()));
    };
    if (!appearance.logo_url) return letter();
    const img = h("img", { alt: "", src: appearance.logo_url, referrerpolicy: "no-referrer", onerror: letter });
    this._logo.className = "logo image";
    this._logo.replaceChildren(img);
  }

  private _renderLauncher() {
    const { _t: t } = this;
    const label = this.isOpen ? t.close : t.open;
    this._launcher.setAttribute("aria-label", this._unread ? `${label}. ${fill(t.newMessages, { n: this._unread })}` : label);
    this._launcher.setAttribute("aria-expanded", String(this.isOpen));
    this._launcher.replaceChildren(icon(this.isOpen ? "down" : "chat", 26), this._badge);
  }

  private _setUnread(n: number) {
    this._unread = n;
    this._badge.textContent = n > 9 ? "9+" : String(n);
    this._badge.hidden = !n;
    this._renderLauncher();
  }

  // ---- Greeting ----

  private _scheduleGreeting() {
    const g = this._config.greeting;
    if (!g.enabled || this._o.tab.get("greeted") || this.chat.messages.length || this.isOpen) return;
    this._greetingTimer = setTimeout(() => {
      if (this.isOpen) return;
      this._o.tab.set("greeted", "1");
      this.showGreeting();
    }, g.delay_seconds * 1000);
  }

  showGreeting() {
    this._hideGreeting();
    const { text, enabled } = this._config.greeting;
    if (!enabled) return;
    this._greeting = h(
      "div",
      { class: "greeting" },
      button({ class: "say", onclick: () => this.open() }, text),
      button({
        class: "icon",
        "aria-label": this._t.dismiss,
        onclick: () => {
          this._hideGreeting();
          this._launcher.focus();
        },
      }, icon("close", 16)),
    );
    this._dock.prepend(this._greeting);
  }

  private _hideGreeting() {
    clearTimeout(this._greetingTimer);
    this._greeting?.remove();
    this._greeting = null;
  }

  // ---- Panel ----

  private _build() {
    if (this._panel) return;
    const { _t: t } = this;
    this._menuButton = button({
      class: "icon",
      "aria-label": t.menu, "aria-expanded": "false",
      onclick: () => (this._menu ? this._closeMenu(true) : this._openMenu()),
    }, icon("more"));
    this._log = h("div", { class: "log", role: "region", "aria-label": t.transcript, tabindex: 0 });
    this._latest = button({
      class: "latest",
      "aria-label": t.latest, hidden: true,
      onclick: () => {
        this._stick = true;
        this._scrollDown();
        this._log.focus({ preventScroll: true });
      },
    }, icon("down"));
    this._log.addEventListener("scroll", () => {
      this._stick = this._log.scrollHeight - this._log.scrollTop - this._log.clientHeight < 48;
      this._latest.hidden = this._stick;
    }, { passive: true });

    this._input = h("textarea", {
      rows: 1, maxlength: MAX_MESSAGE, placeholder: t.placeholder, "aria-label": t.placeholder, enterkeyhint: "send",
      oninput: () => this._onInput(),
      onkeydown: (e: KeyboardEvent) => {
        // 229 is what some browsers report while an input method is composing.
        if (e.key !== "Enter" || e.shiftKey || e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        if (!this.chat.busy) this._submitInput();
      },
    });
    this._go = h("button", {
      class: "go", type: "submit",
      // Keep the on-screen keyboard open when tapping Send.
      onmousedown: (e: Event) => e.preventDefault(),
    });
    this._compose = h("form", {
      class: "compose",
      onsubmit: (e: Event) => {
        e.preventDefault();
        if (this.chat.busy) this.chat.stop();
        else this._submitInput();
      },
    }, this._input, this._go);

    this._panel = h(
      "div",
      { class: "panel", role: "dialog", tabindex: -1, "aria-label": fill(t.dialog, { name: this._config.name }) },
      h("div", { class: "head" },
        this._logo,
        h("div", { class: "title" }, this._heading, this._subtitle),
        h("div", { class: "acts" },
          this._menuButton,
          button({ class: "icon", "aria-label": t.close, onclick: () => this.close() }, icon("close")),
        ),
      ),
      this._offline,
      h("div", { class: "wrap" }, this._log, this._latest),
      h("div", { class: "foot" }, this._quick, this._consent, this._compose, this._counter, this._poweredBy),
    );
    this._panel.addEventListener("pointerdown", (e) => {
      const target = e.target as Node;
      if (this._menu && !this._menu.contains(target) && !this._menuButton.contains(target)) this._closeMenu();
    });
    this._root.prepend(this._panel);
    if (window.ResizeObserver) {
      const observer = new ResizeObserver(() => this._stick && this._scrollDown());
      observer.observe(this._log);
      this._cleanups.push(() => observer.disconnect());
    }
    this._renderConsent();
    this._renderList();
    this._renderState();
  }

  private _focusInside() {
    // Focusing the input on a phone would open the keyboard over the welcome text.
    if (this._touch.matches || this._compose.hidden) this._panel!.focus({ preventScroll: true });
    else this._input.focus({ preventScroll: true });
  }

  private _scrollDown() {
    if (this._log) this._log.scrollTop = this._log.scrollHeight;
  }

  private _watching() {
    return this.isOpen && !document.hidden;
  }

  private _markSeen() {
    const ids = this.chat.messages.map((m) => m.id).filter(Boolean);
    if (ids.length) this._o.store.set("seen", ids[ids.length - 1]!);
  }

  private _incoming(m: Message) {
    const text = renderMarkdown(m.text).textContent ?? "";
    const who = m.role === "agent" ? m.author || this._t.team : this._config.name;
    this._announce(`${who}: ${text}`);
    if (this._watching()) this._markSeen();
    else if (!this.isOpen) this._setUnread(this._unread + 1);
    this._o.onEvent("message_received", { role: m.role });
  }

  private _announce(text: string) {
    // Emptying first makes a repeated sentence count as a change.
    this._live.textContent = "";
    setTimeout(() => (this._live.textContent = text), 80);
  }

  // ---- Rendering ----

  private _renderList() {
    if (!this._panel) return;
    const keep = new Set(this.chat.messages.map((m) => m.key));
    this._nodes.forEach((n, key) => {
      if (keep.has(key)) return;
      clearTimeout(n.timer);
      this._nodes.delete(key);
    });
    const wanted: HTMLElement[] = [this._welcome];
    for (const m of this.chat.messages) {
      if (!this._nodes.has(m.key)) {
        this._nodes.set(m.key, { el: h("div"), at: 0 });
        this._renderMessage(m);
      }
      wanted.push(this._nodes.get(m.key)!.el);
    }
    if (!this.chat.hasVisitorMessages && this._suggest.childElementCount) wanted.push(this._suggest);
    if (this._form) wanted.push(this._form);

    // Only touch what changed, so focus inside untouched nodes survives.
    [...this._log.children].forEach((el) => wanted.includes(el as HTMLElement) || el.remove());
    wanted.forEach((el, i) => {
      if (this._log.children[i] !== el) this._log.insertBefore(el, this._log.children[i] ?? null);
    });
    const latest = this.chat.messages[this.chat.messages.length - 1];
    if (this._stick || latest?.role === "visitor") this._scrollDown();
  }

  private _renderMessage(m: Message) {
    const node = this._nodes.get(m.key);
    if (!node) return;
    clearTimeout(node.timer);
    const wait = m.state === "streaming" ? node.at + RENDER_EVERY - performance.now() : 0;
    if (wait > 0) {
      node.timer = setTimeout(() => this._renderMessage(m), wait);
      return;
    }
    node.at = performance.now();
    node.el.className = `msg ${m.role}`;
    node.el.replaceChildren(...this._messageParts(m));
    if (this._stick) this._scrollDown();
  }

  private _markdownLabels() {
    return { newTab: this._t.newTab, scrollable: this._t.scrollable };
  }

  private _messageParts(m: Message): (Node | string)[] {
    const { _t: t } = this;
    if (m.role === "system") return [m.text];
    if (m.role === "visitor") {
      return [
        h("span", { class: "sr" }, `${t.you}: `),
        h("div", { class: "bubble" }, m.text),
        ...(m.error
          ? [h("div", { class: "error", role: "alert" }, m.error, m.canRetry && button({
              onclick: () => {
                void this.chat.retry(m);
                this._focusInside();
              },
            }, icon("restart", 16), t.retry))]
          : []),
      ];
    }

    const parts: Node[] = [];
    if (m.role === "agent") parts.push(h("div", { class: "who" }, m.author || t.team));
    else parts.push(h("span", { class: "sr" }, `${this._config.name}: `));
    const live = m.state === "pending" || m.state === "streaming";
    let sources: { el: HTMLElement; reveal(n: number): void } | null = null;
    if (m.sources.length && !live) sources = this._sourceList(m.sources);
    if (m.text) {
      parts.push(h("div", { class: "bubble" }, renderMarkdown(m.text, {
        streaming: live,
        ...this._markdownLabels(),
        citation: m.role !== "bot" ? undefined : (n) => {
          const source = m.sources.find((s) => s.n === n);
          if (live) return h("span", { class: "cite" }, String(n));
          if (!source) return null;
          return button({
            class: "cite",
            "aria-label": fill(t.source, { n, title: source.title }), title: source.title,
            onclick: () => sources!.reveal(n),
          }, String(n));
        },
      })));
    }
    if (m.state === "pending" || (m.state === "streaming" && !m.text)) {
      const dots = h("span", { class: "dots", "aria-hidden": "true" }, h("i"), h("i"), h("i"));
      parts.push(h("div", { class: "working" }, dots, m.statusText || h("span", { class: "sr" }, t.thinking)));
    }
    for (const a of m.actions) {
      const text = { ticket_created: t.ticketCreated, lead_saved: t.leadSaved, handoff_requested: t.handoffRequested }[a.type];
      if (text) parts.push(h("div", { class: "done" }, icon("check", 16), a.reference ? `${text}: ${a.reference}` : text));
    }
    if (m.state === "stopped") parts.push(h("div", { class: "done" }, t.stopped));
    if (sources) parts.push(sources.el);
    if (m.role === "bot" && m.id && m.text && !live) parts.push(this._rating(m));
    return parts;
  }

  private _rating(m: Message) {
    const vote = (value: "up" | "down", label: string) => {
      const b = h("button", {
        class: value, type: "button", "aria-label": label, title: label,
        onclick: async () => {
          const rated = this.chat.rate(m, value);
          this._nodes.get(m.key)?.el.querySelector<HTMLElement>(`.rate .${value}`)?.focus();
          await rated;
        },
      }, icon("up", 17));
      b.setAttribute("aria-pressed", String(m.feedback === value));
      return b;
    };
    return h("div", { class: "rate" }, vote("up", this._t.helpful), vote("down", this._t.notHelpful));
  }

  private _sourceList(items: Citation[]) {
    const { _t: t } = this;
    const rows = new Map<number, { row: HTMLElement; title: HTMLElement; set(open: boolean): void }>();
    const el = h("div", { class: "sources" }, h("h3", {}, t.sources));
    for (const s of items) {
      const url = webUrl(s.url);
      const body = h("div", { class: "excerpt", hidden: true },
        s.excerpt && h("p", {}, s.excerpt),
        url && external({ href: url, rel: "noopener nofollow ugc" }, t.newTab, t.openSource, icon("link", 14)),
      );
      const set = (open: boolean) => {
        body.hidden = !open;
        title.setAttribute("aria-expanded", String(open));
      };
      const title = button({ "aria-expanded": "false", onclick: () => set(body.hidden) },
        h("span", { class: "n" }, String(s.n)), h("span", { class: "t" }, s.title), icon("down", 16));
      const row = h("div", { class: "src" }, title, body);
      rows.set(s.n, { row, title, set });
      el.append(row);
    }
    return {
      el,
      reveal: (n: number) => {
        const r = rows.get(n);
        if (!r) return;
        r.set(true);
        r.title.focus({ preventScroll: true });
        // "nearest" moves the transcript only; the host page never scrolls.
        r.row.scrollIntoView({ block: "nearest" });
      },
    };
  }

  private _renderState() {
    const { _t: t, chat, _config: config } = this;
    const { status, busy, agent } = chat;
    const person = status === "waiting" || status === "human";
    const line =
      status === "waiting" ? t.waiting
      : status === "human" ? (agent ? fill(t.withAgent, { name: agent }) : t.team)
      : status === "closed" ? t.closed
      : config.away.active && config.handoff ? t.away
      : t.assistant;
    this._subtitle.textContent = line;
    if (status !== this._lastStatus) {
      this._lastStatus = status;
      if (this.isOpen) this._announce(line);
    }
    if (!this._panel) return;

    this._go.replaceChildren(icon(busy ? "stop" : "send"));
    this._go.setAttribute("aria-label", busy ? t.stop : t.send);
    this._onInput();
    this._renderQuick(person);
  }

  private _renderQuick(person: boolean) {
    const { _t: t, _config: config } = this;
    const focused = this._quick.contains(this._shadow.activeElement);
    const items = [
      config.handoff && !person
        ? button({
            onclick: () => this._withConsent(() => void this.chat.handoff(config.away.active)),
          }, icon("person", 16), t.person)
        : null,
      config.booking_url ? external({ href: config.booking_url }, t.newTab, icon("calendar", 16), t.book) : null,
      config.whatsapp_number
        ? external({
            href: `https://wa.me/${config.whatsapp_number}`,
            // Carry the last question over; the visitor sees it before sending.
            onclick: (e: Event) => {
              const question = this._lastQuestion().slice(0, 500);
              if (question) (e.currentTarget as HTMLAnchorElement).search = `?text=${encodeURIComponent(question)}`;
            },
          }, t.newTab, icon("phone", 16), t.whatsapp)
        : null,
    ].filter((x): x is HTMLButtonElement | HTMLAnchorElement => !!x);
    this._quick.replaceChildren(...items);
    this._quick.hidden = !items.length;
    if (focused) (this._quick.firstElementChild as HTMLElement | null ?? this._panel!).focus();
  }

  private _lastQuestion() {
    const asked = this.chat.messages.filter((m) => m.role === "visitor");
    return asked[asked.length - 1]?.text ?? "";
  }

  // ---- Writing ----

  private _onInput() {
    const { _input: input, _counter: counter, _go: go } = this;
    input.style.height = "";
    if (input.scrollHeight > input.clientHeight) input.style.height = `${Math.min(input.scrollHeight, 128)}px`;
    const left = MAX_MESSAGE - input.value.length;
    counter.hidden = left > MAX_MESSAGE - COUNTER_FROM;
    counter.textContent = fill(this._t.tooLong, { n: left });
    const empty = !input.value.trim() && !this.chat.busy;
    // Not the disabled attribute: that would drop keyboard focus from the button.
    if (empty) go.setAttribute("aria-disabled", "true");
    else go.removeAttribute("aria-disabled");
  }

  private _submitInput() {
    const text = this._input.value;
    if (!text.trim()) return;
    this._input.value = "";
    this._onInput();
    this._stick = true;
    void this.chat.send(text);
  }

  private _submit(text: string) {
    this._withConsent(() => {
      this._stick = true;
      void this.chat.send(text);
      this._focusInside();
    });
  }

  // ---- Consent ----

  private _consentKey() {
    const { text, privacy_url } = this._config.consent;
    return fingerprint(text + privacy_url);
  }

  private _withConsent(action: () => void) {
    if (this._accepted) return action();
    this._afterConsent = action;
    this._renderConsent();
    this._consent.querySelector("button")!.focus();
    this._announce(this._t.consentFirst);
  }

  private _renderConsent() {
    if (!this._panel) return;
    const { _t: t } = this;
    const { text, privacy_url } = this._config.consent;
    this._compose.hidden = !this._accepted;
    this._consent.hidden = this._accepted;
    if (this._accepted) return this._consent.replaceChildren();
    this._consent.replaceChildren(
      h("p", {},
        this._afterConsent && h("strong", {}, `${t.consentFirst} `),
        text || t.consentDefault,
        privacy_url && " ",
        privacy_url && external({ href: privacy_url }, t.newTab, t.privacy),
      ),
      button({
        class: "btn primary wide",
        onclick: () => {
          this._accepted = true;
          this._o.store.set("consent", this._consentKey());
          this._renderConsent();
          this._focusInside();
          const next = this._afterConsent;
          this._afterConsent = null;
          next?.();
        },
      }, t.agree),
    );
  }

  // ---- Contact form ----

  private _showForm(reason: FormReason) {
    this._build();
    const { _t: t, _config: config } = this;
    if (!this._form) {
      const intro = reason === "limit" ? t.formLimit : reason === "away" ? config.away.message || t.formAway : "";
      this._form = contactForm({
        t,
        id: `${this._id}-form`,
        intro,
        message: reason === "request" ? "" : this._lastQuestion(),
        submit: (details) =>
          new Promise<void>((resolve, reject) =>
            this._withConsent(() => {
              this._o.transport.remember();
              this.chat.contact(details).then((reference) => {
                this._closeForm();
                const sent = `${fill(t.sent, details as unknown as Record<string, string>)} ${reference ? fill(t.reference, { ref: reference }) : ""}`.trim();
                this.chat.note(sent);
                this._announce(sent);
                this._scrollDown();
                resolve();
              }, reject);
            }),
          ),
        close: () => this._closeForm(),
      });
    }
    this._renderList();
    // Bring the title of the form into view rather than its end.
    this._stick = false;
    this._log.scrollTop = this._form.offsetTop - 12;
    this._announce(t.leaveMessage);
  }

  private _closeForm() {
    this._form = null;
    this._renderList();
    this._focusInside();
  }

  // ---- Menu and confirmation ----

  private _openMenu() {
    const { _t: t, _config: config } = this;
    const item = (name: "mail" | "restart" | "trash", label: string, action: () => void, extra = "") =>
      button({ class: extra,
        onclick: () => {
          this._closeMenu(true);
          action();
        },
      }, icon(name, 18), label);
    this._menu = h("div", { class: "menu", role: "group", "aria-label": t.menu },
      (config.handoff || config.actions.tickets || config.actions.leads || config.away.active) &&
        item("mail", t.leaveMessage, () => {
          this._showForm("request");
          this._form!.querySelector("input")!.focus({ preventScroll: true });
        }),
      item("restart", t.newChat, () => this._startOver()),
      item("trash", t.deleteData, () => this._confirmDelete(), "danger"),
    );
    this._menu.addEventListener("focusout", (e) => {
      const next = e.relatedTarget as Node | null;
      if (next && !this._menu?.contains(next) && next !== this._menuButton) this._closeMenu();
    });
    this._panel!.append(this._menu);
    this._menuButton.setAttribute("aria-expanded", "true");
    this._menu.querySelector("button")!.focus();
  }

  private _closeMenu(focus = false) {
    if (!this._menu) return;
    this._menu.remove();
    this._menu = null;
    this._menuButton.setAttribute("aria-expanded", "false");
    if (focus) this._menuButton.focus();
  }

  private async _startOver() {
    try {
      await this.chat.startOver();
      this._form = null;
      this._renderList();
      this._stick = true;
      this._focusInside();
    } catch {
      this.chat.note(this._t.actionFailed);
    }
  }

  private _confirmDelete() {
    const { _t: t, _id: id } = this;
    const problem = h("p", { class: "problem", role: "alert", hidden: true }, t.actionFailed);
    const yes = button({
      class: "btn stop",
      onclick: async () => {
        yes.disabled = true;
        try {
          await this._o.transport.deleteMe();
          this._o.transport.forget();
          this._o.store.remove("seen");
          this._o.store.remove("consent");
          this._form = null;
          this.chat.clear();
          this.configure(this._config);
          this._closeVeil();
          this.chat.note(t.deleted);
          this._announce(t.deleted);
          this._focusInside();
        } catch {
          problem.hidden = false;
          yes.disabled = false;
          yes.focus();
        }
      },
    }, t.deleteYes);
    const no = button({ class: "btn", onclick: () => this._closeVeil(true) }, t.cancel);
    this._veil = h("div", { class: "veil" },
      h("div", { class: "card", role: "alertdialog", "aria-modal": "true", "aria-labelledby": `${id}-dt`, "aria-describedby": `${id}-dd` },
        h("h3", { id: `${id}-dt` }, t.deleteTitle),
        h("p", { id: `${id}-dd` }, t.deleteText),
        problem,
        h("div", { class: "row" }, no, yes),
      ),
    );
    this._panel!.append(this._veil);
    no.focus();
  }

  private _closeVeil(focus = false) {
    if (!this._veil) return;
    this._veil.remove();
    this._veil = null;
    if (focus) this._menuButton.focus();
  }

  // ---- Keyboard ----

  private _onKey(e: KeyboardEvent) {
    if (e.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      if (this._menu) this._closeMenu(true);
      else if (this._veil) this._closeVeil(true);
      else if (this.isOpen) this.close();
      return;
    }
    const trap = this._veil ?? (this.isOpen && this._root.classList.contains("full") ? this._panel : null);
    if (e.key !== "Tab" || !trap) return;
    const list = [...trap.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length);
    if (!list.length) return;
    const active = this._shadow.activeElement;
    const inside = active && active !== trap && trap.contains(active);
    if (e.shiftKey ? active === list[0] || !inside : active === list[list.length - 1] || !inside) {
      e.preventDefault();
      (e.shiftKey ? list[list.length - 1] : list[0]).focus();
    }
  }
}
