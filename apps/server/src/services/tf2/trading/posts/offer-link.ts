import { tradeOfferPartner } from "@hype/contracts/tf2-trading/steam";
import { toAccountId } from "@hype/db/lib/steamid";

import { invalidInput } from "../errors";

/**
 * A trade offer link on a post must open a trade with the poster's own Steam
 * account (the one on their session), not someone else's.
 */
export function assertOwnOfferLink(
	url: string,
	steamId: string,
	path = "tradeOfferUrl"
): void {
	if (tradeOfferPartner(url) !== String(toAccountId(steamId))) {
		throw invalidInput(
			"This trade offer link belongs to another Steam account",
			path
		);
	}
}
