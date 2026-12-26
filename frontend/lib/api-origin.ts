/** Server only: where the backend listens. Read on every request, never at build time. */
export function apiOrigin(): string {
  return (process.env.API_INTERNAL_URL || "http://localhost:8000").replace(/\/+$/, "");
}
