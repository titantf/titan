/**
 * One public API read for a share card: without a session (what a signed-out
 * visitor sees), reused for `revalidate` seconds, null when it fails.
 */
import { apiGetPublic } from "@/lib/api";

import { OG_REVALIDATE } from "./theme";

export const cardRead = <T>(
	path: string,
	revalidate: number = OG_REVALIDATE
): Promise<T | null> =>
	apiGetPublic<T>(path, {}, { revalidate }).catch(() => null);
