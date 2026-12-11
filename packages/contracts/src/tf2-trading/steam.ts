// Trade offer links as the trading board accepts them, beside the SteamID64
// schema every TF2 area shares (../tf2-shared/ids, passed on here for the
// board's routes). The server converts ids with @hype/db/lib/steamid; these
// schemas only check what a client sends.

import { z } from "zod";

export { steamId64Schema } from "../tf2-shared/ids";

const TRADE_OFFER_URL =
	/^https:\/\/steamcommunity\.com\/tradeoffer\/new\/\?partner=(?<partner>\d{1,10})&token=(?<token>[A-Za-z0-9_-]{8})$/u;

/**
 * A Steam trade offer link exactly as Steam writes it:
 * https://steamcommunity.com/tradeoffer/new/?partner=<account id>&token=<8 chars>
 * The link opens a trade in Steam itself; the board never sends offers.
 */
export const tradeOfferUrlSchema = z
	.string()
	.trim()
	.max(200)
	.regex(TRADE_OFFER_URL, "Not a Steam trade offer link");

/** The account id a valid trade offer link points at, as text. */
export function tradeOfferPartner(url: string): string | undefined {
	return TRADE_OFFER_URL.exec(url)?.[1];
}
