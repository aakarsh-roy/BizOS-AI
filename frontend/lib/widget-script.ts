import type { BizChat } from "@/widget/src/index";

let loading: Promise<BizChat> | null = null;

/** Loads the same script customers' websites use, without starting a chat on this page. */
export function loadWidget(): Promise<BizChat> {
  if (window.BizChat) return Promise.resolve(window.BizChat);
  loading ??= new Promise<BizChat>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/widget.js";
    script.async = true;
    const fail = () => {
      script.remove();
      loading = null;
      reject(new Error("The chat preview could not be loaded"));
    };
    script.onload = () => (window.BizChat ? resolve(window.BizChat) : fail());
    script.onerror = fail;
    document.head.append(script);
  });
  return loading;
}
