// Server-side read of the Weapondex (#4586).
import type { WeaponDexResponse } from "@hype/contracts/weapons/dex";

import { apiGetPublic } from "@/lib/api";

/** Every weapon; null when the API does not answer: the page then asks. */
export const loadWeapondex = (): Promise<WeaponDexResponse | null> =>
	apiGetPublic<WeaponDexResponse>("/api/weapons", {}, { revalidate: 60 }).catch(
		() => null
	);
