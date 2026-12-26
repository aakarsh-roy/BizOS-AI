/** Filters and open records live in the address, so a view can be bookmarked, shared and reached with Back. */

type Reader = (value: string | null) => string;
export type UrlSpec = Record<string, Reader>;
export type UrlState<S extends UrlSpec> = { [K in keyof S]: string };

/** Anything not in the list is ignored: an edited address must not turn into a failed request. */
export const oneOf =
  (values: readonly string[]): Reader =>
  (value) =>
    value !== null && values.includes(value) ? value : "";

export const text =
  (max = 100): Reader =>
  (value) =>
    (value ?? "").trim().slice(0, max);

/** A calendar day, such as 2026-03-09. */
export const day = (): Reader => (value) =>
  value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) ? value : "";

/** Empty means the first page. */
export const pageNumber = (): Reader => (value) => {
  const page = Number(value);
  return Number.isInteger(page) && page > 1 && page <= 10_000 ? String(page) : "";
};

export function readUrl<S extends UrlSpec>(params: { get(name: string): string | null }, spec: S): UrlState<S> {
  return Object.fromEntries(Object.entries(spec).map(([name, read]) => [name, read(params.get(name))])) as UrlState<S>;
}

/** Applies changes to a query string. Empty values are removed, everything else stays. */
export function patchQuery(search: string, patch: Record<string, string>): string {
  const params = new URLSearchParams(search);
  for (const [name, value] of Object.entries(patch)) {
    if (value) params.set(name, value);
    else params.delete(name);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}
