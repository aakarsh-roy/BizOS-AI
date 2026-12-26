import { getBrand } from "./brand";
import { readableInk } from "./brand-color";

/** The desk bell mark as standalone SVG, in the deployment's colour. */
export function brandIconSvg(rounded = true): string {
  const { color } = getBrand();
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
    `<rect width="32" height="32" rx="${rounded ? 7 : 0}" fill="${color}"/>` +
    `<path fill="${readableInk(color)}" d="M14.5 7.5h3a.9.9 0 0 1 0 1.8h-.6v1.6A8.6 8.6 0 0 1 24.6 19H7.4a8.6 8.6 0 0 1 7.7-8.1V9.3h-.6a.9.9 0 0 1 0-1.8ZM7 21h18a1.5 1.5 0 0 1 0 3H7a1.5 1.5 0 0 1 0-3Z"/>` +
    `</svg>`
  );
}
