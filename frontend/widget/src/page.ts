/** The only code that touches the host page outside our own element. */

type Saved = [property: string, value: string, priority: string];

const LOCK: Record<string, string> = { position: "fixed", left: "0", right: "0", width: "100%", overflow: "hidden" };

/** Stop the page behind a full-screen panel from scrolling. Returns the undo function. */
export function lockScroll(): () => void {
  const { body, documentElement: html } = document;
  const y = window.scrollY;
  const x = window.scrollX;
  const styles: Record<string, string> = { ...LOCK, top: `${-y}px` };
  const saved: Saved[] = Object.keys(styles).map((p) => [p, body.style.getPropertyValue(p), body.style.getPropertyPriority(p)]);
  const hadStyle = body.hasAttribute("style");
  for (const [p, v] of Object.entries(styles)) body.style.setProperty(p, v, "important");
  return () => {
    for (const [p, v, priority] of saved) {
      if (v) body.style.setProperty(p, v, priority);
      else body.style.removeProperty(p);
    }
    if (!hadStyle && !body.getAttribute("style")) body.removeAttribute("style");
    // "instant" beats a page-wide smooth scrolling rule.
    html.scrollTo({ left: x, top: y, behavior: "instant" });
  };
}

/** Inline important styles win against any host stylesheet, including "* { all: unset !important }". */
export function shieldHost(host: HTMLElement, inline: boolean) {
  const styles: Record<string, string> = {
    all: "initial",
    display: "block",
    direction: "ltr",
    ...(inline
      ? { position: "relative", width: "100%", height: "100%" }
      : { position: "fixed", bottom: "0", right: "0", width: "0", height: "0", overflow: "visible", "z-index": "2147483647" }),
  };
  for (const [p, v] of Object.entries(styles)) host.style.setProperty(p, v, "important");
}

/** Attach styles in a way that also works under a strict style-src policy. */
export function addStyles(shadow: ShadowRoot, css: string) {
  const text = `:host{all:initial}${css}`;
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(text);
    shadow.adoptedStyleSheets = [sheet];
  } catch {
    const style = document.createElement("style");
    style.textContent = text;
    shadow.append(style);
  }
}
