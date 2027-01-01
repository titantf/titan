// What a Steam trade URL looks like and whose it is (#1738). The
// server's rule is services/commerce/trade-url.ts.
import { isSteamId64 } from "@hype/contracts/tf2-shared/steam-id64";

/** What Steam gives a player as their trade URL. */
export const TRADE_URL_RE =
	/^https:\/\/steamcommunity\.com\/tradeoffer\/new\/\?partner=\d{1,12}&token=[a-zA-Z0-9_-]{1,16}$/;
const PARTNER = /[?&]partner=(\d{1,10})(?:&|$)/;
// BigInt() calls, not literals: apps/web compiles for ES2017.
const STEAM_ID64_BASE = BigInt("76561197960265728");

/** The trade URL is surely another Steam account's; false when unsure. */
export function isForeignTradeUrl(
	tradeUrl: string,
	steamId: string | null | undefined
): boolean {
	const partner = PARTNER.exec(tradeUrl)?.[1];
	return Boolean(
		partner &&
			steamId &&
			isSteamId64(steamId) &&
			String(STEAM_ID64_BASE + BigInt(partner)) !== steamId
	);
}
