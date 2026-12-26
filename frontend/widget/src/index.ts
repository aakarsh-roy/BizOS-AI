import { Api, ApiError } from "./api";
import { normalizeConfig } from "./config";
import { en, loadStrings, pickLanguage } from "./i18n";
import { previewTransport } from "./preview";
import { SafeStore } from "./storage";
import type { PartialConfig } from "./types";
import { Widget } from "./widget";

export interface PreviewHandle {
  update(config: PartialConfig): void;
  open(): void;
  close(): void;
  destroy(): void;
}

export interface BizChat {
  open(): void;
  close(): void;
  toggle(): void;
  destroy(): void;
  preview(container: HTMLElement, config: PartialConfig): PreviewHandle;
  /** Set by the host page to receive events. Never carries message text. */
  onEvent?: (name: string, data?: Record<string, unknown>) => void;
  /** True while a chatbot is running on this page. */
  readonly active: boolean;
}

declare global {
  interface Window {
    BizChat?: BizChat;
  }
}

const SCRIPT = "script[data-bot], script[data-chatbot-id]";
/** Pages that keep removing our element should not end up in an endless fight. */
const MAX_REATTACH = 50;
const RECONNECT = [5000, 20_000, 60_000];

function findScript(): HTMLScriptElement | null {
  const current = document.currentScript as HTMLScriptElement | null;
  // currentScript is null when a bundler or a framework runs the file.
  return current?.matches(SCRIPT) ? current : document.querySelector<HTMLScriptElement>(SCRIPT);
}

function whenIdle(run: () => void) {
  const idle = () => ("requestIdleCallback" in window ? requestIdleCallback(run, { timeout: 2500 }) : setTimeout(run, 200));
  if (document.readyState === "complete") idle();
  else window.addEventListener("load", idle, { once: true });
}

function emit(name: string, data?: Record<string, unknown>) {
  try {
    window.BizChat?.onEvent?.(name, data);
  } catch (e) {
    console.error("[chat widget] onEvent failed", e);
  }
}

function mount(script: HTMLScriptElement) {
  const botId = (script.getAttribute("data-bot") || script.getAttribute("data-chatbot-id"))!;
  const apiBase = (script.getAttribute("data-api") || new URL("/api", script.src || location.href).href).replace(/\/+$/, "");
  const lang = pickLanguage(script.getAttribute("data-lang"));
  const store = new SafeStore("localStorage", `bizchat:${botId}:`);
  const tab = new SafeStore("sessionStorage", `bizchat:${botId}:`);
  const api = new Api(apiBase, botId, store);

  let widget: Widget | null = null;
  let wantOpen = false;
  let dead = false;
  let failures = 0;
  let reattached = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;

  // Frameworks may replace the body or its children when navigating.
  const observer = new MutationObserver(() => {
    if (!widget || widget.host.isConnected || !document.body || ++reattached > MAX_REATTACH) return;
    document.body.append(widget.host);
    widget.reattached();
    watch();
  });
  const watch = () => {
    observer.disconnect();
    observer.observe(document.documentElement, { childList: true });
    observer.observe(document.body, { childList: true });
  };

  const start = async () => {
    if (dead || widget) return;
    clearTimeout(retry);
    try {
      const [session, t] = await Promise.all([api.connect(), loadStrings(lang, script.src || location.href)]);
      if (dead || widget) return;
      widget = new Widget({
        config: normalizeConfig(session.config, apiBase), transport: api, t, lang, store, tab, onEvent: emit,
      });
      api.onSession = (s) => {
        widget?.chat.renewed(s);
        widget?.configure(normalizeConfig(s.config, apiBase));
      };
      document.body.append(widget.host);
      watch();
      widget.start(session);
      if (wantOpen) widget.open();
      emit("ready");
    } catch (e) {
      if (dead) return;
      const status = e instanceof ApiError ? e.status : 0;
      if (status >= 400 && status < 500 && status !== 429) {
        // A setup mistake. Visitors see nothing; the site owner finds this in the console.
        console.warn(`[chat widget] Not shown: ${(e as ApiError).message || (e as ApiError).code}`);
        return;
      }
      const delay = RECONNECT[failures++];
      if (delay) retry = setTimeout(start, delay);
    }
  };
  const online = () => void start();
  window.addEventListener("online", online);

  const boot = () => whenIdle(start);
  if (document.body) boot();
  else document.addEventListener("DOMContentLoaded", boot, { once: true });

  return {
    open() {
      wantOpen = true;
      if (widget) widget.open();
      else void start();
    },
    close() {
      wantOpen = false;
      widget?.close();
    },
    toggle() {
      if (widget?.isOpen || (!widget && wantOpen)) this.close();
      else this.open();
    },
    destroy() {
      dead = true;
      clearTimeout(retry);
      observer.disconnect();
      window.removeEventListener("online", online);
      widget?.destroy();
      widget = null;
    },
  };
}

function preview(container: HTMLElement, config: PartialConfig): PreviewHandle {
  const widget = new Widget({
    config: normalizeConfig(config, location.href), transport: previewTransport(en), t: en, lang: "en", store: new SafeStore(), tab: new SafeStore(), inline: true,
    onEvent: (name) => name === "close" && widget.showGreeting(),
  });
  container.append(widget.host);
  widget.open(false);
  return {
    update(next) {
      widget.configure(normalizeConfig(next, location.href));
      if (!widget.isOpen) widget.showGreeting();
    },
    open: () => widget.open(false),
    close: () => widget.close(),
    destroy: () => widget.destroy(),
  };
}

function init() {
  // The snippet may be on the page twice: the first one wins.
  if (window.BizChat?.active) return;
  const script = findScript();
  if (window.BizChat && !script) return;
  let running = script ? mount(script) : null;
  window.BizChat = {
    onEvent: window.BizChat?.onEvent,
    open: () => running?.open(),
    close: () => running?.close(),
    toggle: () => running?.toggle(),
    destroy() {
      running?.destroy();
      running = null;
    },
    preview,
    get active() {
      return !!running;
    },
  };
}

init();
