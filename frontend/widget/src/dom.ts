type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** Small element builder. Only ever sets attributes, listeners and text nodes. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v as EventListener);
    else attr(el, k, v === true ? "" : String(v));
  }
  el.append(...children.filter((c): c is Node | string => !!c));
  return el;
}

export const button = (props: Props, ...children: Child[]) => h("button", { type: "button", ...props }, ...children);

export const div = (name: string, ...children: Child[]) => h("div", { class: name }, ...children);

/** Set an attribute; false removes it. */
export function attr(el: Element, name: string, value: string | number | false) {
  if (value === false) el.removeAttribute(name);
  else el.setAttribute(name, String(value));
}

/** Text for screen readers only. */
export const hidden = (text: string) => h("span", { class: "sr" }, text);

/** A link that opens in a new tab and says so to screen readers. */
export const external = (props: Props, note: string | undefined, ...children: Child[]) =>
  h("a", { target: "_blank", rel: "noopener", ...props }, ...children, note && hidden(` (${note})`));

const NS = "http://www.w3.org/2000/svg";

/** 24px line icons. Colour and line style come from the stylesheet. */
const PATHS = {
  chat: "M20 11.5a7.5 7.5 0 0 1-7.5 7.5c-1.3 0-2.5-.3-3.6-.8L4 19.5l1.4-4.2A7.5 7.5 0 1 1 20 11.5Z",
  close: "M6 6l12 12M18 6 6 18",
  down: "M6 9.5l6 6 6-6",
  more: "M11.7 5.5h.6v.4h-.6zM11.7 11.8h.6v.4h-.6zM11.7 18.1h.6v.4h-.6z",
  send: "M12 19V5M6 11l6-6 6 6",
  stop: "M7.5 7.5h9v9h-9z",
  up: "M7 11v9H4v-9h3Zm0 0 4-7.5c1.4 0 2.3 1.1 2 2.4L12.3 10H18a2 2 0 0 1 2 2.3l-1.1 6A2 2 0 0 1 16.9 20H7",
  person: "M12 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM5 20c0-3.3 3.1-5.5 7-5.5s7 2.2 7 5.5",
  calendar: "M5 6.5h14V20H5zM5 10.5h14M8.5 4v4M15.5 4v4",
  phone: "M8.2 4.5 5.5 5c-.6.1-1 .6-1 1.2C5 13.6 10.4 19 17.8 19.5c.6 0 1.1-.4 1.2-1l.5-2.7-4-2-1.7 1.7a11 11 0 0 1-5.3-5.3l1.7-1.7-2-4Z",
  mail: "M4 6h16v12H4zM4.5 6.5 12 12.5l7.5-6",
  restart: "M5 12a7 7 0 1 0 2.3-5.2M5 4.5V8.5h4",
  trash: "M5 7h14M9.5 7V4.5h5V7M7 7l.8 12.5h8.4L17 7M10.5 10.5v5.5M13.5 10.5v5.5",
  check: "M5 12.5l4.5 4.5L19 7.5",
  link: "M9 7h8v8M17 7 7 17",
  alert: "M12 8v5M12 16.2v.01M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17Z",
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName, size = 20): SVGSVGElement {
  const svg = document.createElementNS(NS, "svg");
  const attrs = { viewBox: "0 0 24 24", width: size, height: size, "aria-hidden": "true" };
  for (const [k, v] of Object.entries(attrs)) attr(svg, k, v);
  const path = document.createElementNS(NS, "path");
  attr(path, "d", PATHS[name]);
  svg.append(path);
  return svg;
}
