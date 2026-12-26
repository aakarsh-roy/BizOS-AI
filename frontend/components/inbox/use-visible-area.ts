"use client";

import { useEffect, useRef } from "react";

/**
 * Keeps a full-screen view inside the part of the screen the on-screen keyboard
 * leaves free, so the reply box is never behind it. Does nothing on wide screens.
 */
export function useVisibleArea<T extends HTMLElement>() {
  const element = useRef<T>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    const box = element.current;
    if (!viewport || !box) return;
    const phone = window.matchMedia("(width < 48rem)");
    const fit = () => {
      // Pinch zoom also shrinks the visible part. The layout must not follow that.
      const apply = phone.matches && viewport.scale === 1;
      box.style.height = apply ? `${viewport.height}px` : "";
      box.style.top = apply ? `${viewport.offsetTop}px` : "";
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    phone.addEventListener("change", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
      phone.removeEventListener("change", fit);
    };
  }, []);
  return element;
}
