/** Only paths on this site: a crafted `next` must not send people elsewhere after login. */
export function safeNext(value: string | null | undefined, fallback = "/overview"): string {
  if (!value || !/^\/(?![/\\])/.test(value)) return fallback;
  return value;
}
