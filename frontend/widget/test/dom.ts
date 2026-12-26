import { Window } from "happy-dom";

const window = new Window({ url: "https://shop.example/page?secret=1" });
const names = ["document", "location", "localStorage", "sessionStorage", "matchMedia", "MutationObserver", "HTMLElement", "Node", "CSSStyleSheet"];
Object.assign(globalThis, { window });
for (const name of names) {
  const value = (window as unknown as Record<string, unknown>)[name];
  Object.defineProperty(globalThis, name, {
    value: typeof value === "function" && name === "matchMedia" ? value.bind(window) : value,
    configurable: true,
    writable: true,
  });
}

export function html(node: Node): string {
  const box = document.createElement("div");
  box.append(node);
  return box.innerHTML;
}
