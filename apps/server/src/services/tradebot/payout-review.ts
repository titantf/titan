// The review rules of withdrawals: which ones staff may hand to the bot again,
// and which ones need a look at the bot's offers on Steam before staff close
// them by hand. Shared by the staff queue (commerce/exchange-admin) and the
// bot's withdrawals (./payouts-admin).
import { BOT_PAYOUT_RETRY_REASONS } from "@hype/contracts/bot-exchange";

import { CommerceError } from "../commerce/errors";

interface ReviewLean {
	acceptedAt?: Date | null | undefined;
	offerIds?: string[] | null;
	reason?: string | null | undefined;
	state: string;
	tradeOfferId?: string | null | undefined;
}

/**
 * Handed over, and closed again by a check before the bot made an offer. Every
 * reason that is not listed here counts as "there may be an offer".
 */
const NO_OFFER_REASONS = new Set<string>([
	...BOT_PAYOUT_RETRY_REASONS,
	"PAYOUT_AMOUNT",
	"PAYOUT_TOO_LARGE",
	"PAYOUT_TRADE_URL",
]);

/** Every Steam offer known for a withdrawal. */
export const payoutOfferIds = (
	payout: ReviewLean | null | undefined
): string[] => [
	...new Set([
		...(payout?.tradeOfferId ? [payout.tradeOfferId] : []),
		...(payout?.offerIds ?? []),
	]),
];

/** Filter: never handed over, or stopped for a reason that made no offer. */
export const APPROVABLE = {
	$or: [
		{ payout: { $exists: false } },
		{
			"payout.offerIds.0": { $exists: false },
			"payout.reason": { $in: [...BOT_PAYOUT_RETRY_REASONS] },
			"payout.state": "review" as const,
			"payout.tradeOfferId": { $exists: false },
		},
	],
};

/** The same rule for one order that was read. */
export const isApprovable = (payout: ReviewLean | null | undefined): boolean =>
	!payout ||
	(payout.state === "review" &&
		payoutOfferIds(payout).length === 0 &&
		(BOT_PAYOUT_RETRY_REASONS as readonly string[]).includes(
			payout.reason ?? ""
		));

/** An offer may exist, so somebody has to look on Steam before it is closed. */
export const needsSteamCheck = (
	payout: ReviewLean | null | undefined
): boolean =>
	Boolean(payout) &&
	(payoutOfferIds(payout).length > 0 ||
		!NO_OFFER_REASONS.has(payout?.reason ?? ""));

export interface SteamCheck {
	/** The player accepted: the question is how that trade ended. */
	accepted?: true;
	id: string;
	offerIds: string[];
	reason: string | null;
}

/** The orders staff have to look up on Steam, with what is known about them. */
export const steamChecksOf = (
	orders: { _id: unknown; payout?: ReviewLean | null }[]
): SteamCheck[] =>
	orders
		.filter((o) => needsSteamCheck(o.payout))
		.map((o) => ({
			...(o.payout?.acceptedAt ? { accepted: true } : {}),
			id: String(o._id),
			offerIds: payoutOfferIds(o.payout),
			reason: o.payout?.reason ?? null,
		}));

const NONE_TAKEN =
	"The bot may have made an offer for this withdrawal. Check on Steam that none is open or accepted, then confirm it.";
const TRADE_ENDED =
	"The player accepted the bot's offer for this withdrawal. Check on Steam how that trade ended. Give the gems back only when it failed or was taken back and the items are with the bot again, then confirm it.";

/** 409 until staff say that they looked. */
export function assertSteamChecked(
	checks: SteamCheck[],
	checked: boolean | undefined
): void {
	if (checks.length > 0 && checked !== true) {
		throw new CommerceError(
			409,
			"STEAM_CHECK_REQUIRED",
			checks.some((c) => c.accepted) ? TRADE_ENDED : NONE_TAKEN,
			{ details: { orders: checks } }
		);
	}
}

const noteOf = (what: string, checks: SteamCheck[]): string =>
	checks.length === 0
		? ""
		: `; checked on Steam ${what}: ${checks
				.map(
					(c) =>
						`${c.id} (${c.reason ?? "no reason"}, offers ${c.offerIds.join(", ") || "unknown"})`
				)
				.join(", ")}`;

/** The staff log's words for the check. */
export const steamCheckNote = (checks: SteamCheck[]): string =>
	noteOf(
		"that no offer is open or accepted",
		checks.filter((c) => !c.accepted)
	) +
	noteOf(
		"how the accepted trade ended",
		checks.filter((c) => c.accepted)
	);
