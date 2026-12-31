// The one check every move of items or currency between two accounts asks
// first: trades (send and accept), listings, buy orders, trade posts, mystery
// boxes, shop gifts and Secret Santa gifts. It runs on the server, inside the
// transaction that moves the items or currency, with the server's clock.
//
// A path names who takes part; this file holds the rules, so no path keeps a
// list of its own:
//   - nobody moves anything while either side has an active ban
//     (../core/bans.ts) or a trade ban (../core/trade-bans.ts);
//   - a new account gives no credits away in its first days
//     (../welcome-boost/hold.ts).
import { type DomainError, isDomainError } from "@hype/contracts/errors";
import { ambientSession } from "@hype/db/lib/tx";
import type { Effect } from "effect";

import { tryFromPromise } from "../../lib/effect/promise";
import { type BanParty, bannedAmong } from "../core/bans";
import { assertMayTrade, tradeBannedAmong } from "../core/trade-bans";
import { assertMaySendCredits } from "../welcome-boost/hold";

import type { Session } from "./common";

/** What the move is: decides which rule text and which item flag applies. */
export type TransferKind = "gift" | "market" | "trade";

export interface TransferCheck {
	/** The signed-in account that acts now. */
	actor: BanParty;
	/** Accounts whose credits go to somebody else in this move. */
	creditsFrom?: BanParty[];
	/** Other accounts that give items or currency in this move. */
	givers?: BanParty[];
	kind: TransferKind;
	/** The server's clock (tests move it). */
	now?: Date;
	/** Accounts that only receive. */
	receivers?: BanParty[];
	/**
	 * The transaction of the move. Null only for a look before it, which the
	 * move itself repeats in its transaction.
	 */
	session: Session | null;
}

/**
 * Refuse the move unless every rule allows it. Throws a `DomainError` the
 * global `onError` renders: `403 BANNED`, `403 TRADE_BANNED`,
 * `409 PARTNER_BANNED`, `403 NEW_ACCOUNT_HOLD`, `409 PARTNER_NEW_ACCOUNT_HOLD`.
 */
export async function assertTransferAllowed(
	check: TransferCheck
): Promise<void> {
	const now = check.now ?? new Date();
	await assertMayTrade(
		check.actor,
		[...(check.givers ?? []), ...(check.receivers ?? [])],
		now,
		check.session
	);
	await assertMaySendCredits(
		check.actor,
		check.creditsFrom ?? [],
		now,
		check.session
	);
}

/**
 * Which of `parties` a move would be refused for, by the rules of
 * `assertTransferAllowed`, without throwing. For a path that picks its own
 * counterparty (a sale into the best buy order) and has to pass over the
 * accounts nothing may reach: read in the same transaction, same clock.
 */
export async function transferBlocked(
	parties: BanParty[],
	now: Date,
	session?: Session | null
): Promise<boolean[]> {
	const site = () => bannedAmong(parties, now, session);
	const trade = () => tradeBannedAmong(parties, now, session);
	// A transaction takes one read at a time; without one both go at once (#3182).
	const [banned, tradeBanned] =
		(session ?? ambientSession())
			? [await site(), await trade()]
			: await Promise.all([site(), trade()]);
	return parties.map((_, i) => Boolean(banned[i] || tradeBanned[i]));
}

/** `assertTransferAllowed` for Effect code: a refusal is a typed failure. */
export const transferAllowedEffect = (
	check: TransferCheck
): Effect.Effect<void, DomainError> =>
	tryFromPromise(() => assertTransferAllowed(check), isDomainError);
