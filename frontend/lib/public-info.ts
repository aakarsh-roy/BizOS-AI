import { cache } from "react";
import type { PublicBrand } from "@/types";
import { apiOrigin } from "./api-origin";

export interface PublicInfo {
  demoBotId: string | null;
  signupEnabled: boolean;
}

/** Server only. Public pages must still open when the API is slow or down. */
export const getPublicInfo = cache(async (): Promise<PublicInfo> => {
  try {
    const response = await fetch(`${apiOrigin()}/api/public/brand`, {
      signal: AbortSignal.timeout(1500),
      next: { revalidate: 60 },
    });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const info = (await response.json()) as PublicBrand;
    return { demoBotId: info.demo_bot_id, signupEnabled: info.signup_enabled };
  } catch {
    return { demoBotId: null, signupEnabled: true };
  }
});
