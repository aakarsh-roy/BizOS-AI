"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

/** The part of the browser's Navigation API used here. Older browsers do not have it. */
interface NavigateEvent extends Event {
  navigationType: string;
  destination: { key: string };
}
interface NavigationApi extends EventTarget {
  traverseTo: (key: string) => unknown;
}

/**
 * Asks before unsaved changes are lost: by a link in the app, the back button,
 * closing the tab or reloading. Show a dialog while `asking` is true.
 */
export function useLeaveGuard(active: boolean) {
  const router = useRouter();
  const [leave, setLeave] = useState<{ go: () => void } | null>(null);
  const allowed = useRef(false);

  useEffect(() => {
    if (!active) return;
    allowed.current = false;
    const navigation = (window as unknown as { navigation?: NavigationApi }).navigation;

    const onUnload = (event: BeforeUnloadEvent) => {
      if (!allowed.current) event.preventDefault();
    };
    const onClick = (event: MouseEvent) => {
      if (allowed.current || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.target === "_blank" || link.origin !== window.location.origin) return;
      // Links inside this page, such as another tab of it, keep the changes.
      if (link.pathname === window.location.pathname) return;
      event.preventDefault();
      event.stopPropagation();
      const href = link.pathname + link.search + link.hash;
      setLeave({ go: () => router.push(href) });
    };
    const onNavigate = (event: Event) => {
      const { navigationType, destination, cancelable } = event as NavigateEvent;
      if (allowed.current || navigationType !== "traverse" || !cancelable) return;
      event.preventDefault();
      setLeave({ go: () => navigation?.traverseTo(destination.key) });
    };

    window.addEventListener("beforeunload", onUnload);
    // Captured first, before the router's own link handling.
    document.addEventListener("click", onClick, true);
    navigation?.addEventListener("navigate", onNavigate);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
      navigation?.removeEventListener("navigate", onNavigate);
    };
  }, [active, router]);

  const confirm = useCallback(() => {
    allowed.current = true;
    leave?.go();
  }, [leave]);
  const stay = useCallback(() => setLeave(null), []);

  return { asking: leave !== null, confirm, stay };
}
