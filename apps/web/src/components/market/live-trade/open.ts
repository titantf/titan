import { apiGetOrNull } from "@/lib/api";
import { getFeatureFlags } from "@/lib/feature-flags";

import { LIVE_TRADES_API } from "./paths";

/**
 * Whether this visitor gets the live trade pages (#535). While the flag is off
 * the API decides: it answers its two test accounts, and 404 everybody else.
 */
export const liveTradesOpen = async (): Promise<boolean> =>
	(await getFeatureFlags()).liveTrades ||
	(await apiGetOrNull(LIVE_TRADES_API)) !== null;
