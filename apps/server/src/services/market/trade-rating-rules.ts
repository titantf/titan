// Which trades can be rated (#1695): asked when a rating is given
// (./trade-ratings.ts) and when a trade is shown (./trade-views.ts).
import { TRADE_RATING } from "@hype/contracts/trade-reputation-limits";

import type { OfferLean } from "./trade-views";

const DAY_MS = 86_400_000;

type SidesOf = Pick<
	OfferLean,
	"gems" | "gift" | "money" | "partnerGems" | "partnerMoney" | "status" | "test"
>;

/**
 * A finished trade in which both sides gave something: the kind that can be
 * rated. A gift, or an offer that asks for nothing, is not one, so an account
 * cannot collect ratings by sending a credit to its friends. Nor is a test.
 */
export const isRealTrade = (
	offer: SidesOf,
	itemsFrom: { partner: boolean; sender: boolean }
): boolean =>
	offer.status === "accepted" &&
	!(offer.gift || offer.test) &&
	(offer.money > 0 || offer.gems > 0 || itemsFrom.sender) &&
	(offer.partnerMoney > 0 || offer.partnerGems > 0 || itemsFrom.partner);

/** Is a trade that finished at `endedAt` still open for ratings? */
export const inRatingWindow = (
	endedAt: Date | null | undefined,
	now: Date
): boolean =>
	Boolean(endedAt) &&
	now.getTime() - (endedAt as Date).getTime() <=
		TRADE_RATING.windowDays * DAY_MS;
