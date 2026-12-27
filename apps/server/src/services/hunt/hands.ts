// Who is ahead in a hunt: the rule of the win when the time is up (./end.ts)
// and of the standings on the page (./view.ts), so the two never differ. A
// card counts the way it does for the nine (./hunts.ts): in the inventory of
// its holder, not wrapped, not for sale.
import type { mongoose } from "@hype/db";

import { bannedAmong } from "../core/bans";
import type { CardCopy } from "./copy";
import type { HuntCardDoc, Id } from "./hunts";

export interface Hand {
	/** The numbers of the cards. */
	cards: number[];
	/** When they got the last of these cards. */
	since: number;
	steamId: string | null;
	userId: Id;
}

/**
 * Since when `holder` has the card, by the rule of the job that looks at the
 * cards (./watch.ts): only its finder has it since the find. That job runs once
 * a minute, so it may not have seen a new holder yet.
 */
function heldSince(
	{ foundAt, foundBy, watch }: HuntCardDoc,
	holder: Id,
	now: Date
): Date {
	if (watch?.holder.equals(holder)) {
		return watch.gotAt;
	}
	return !watch && foundBy?.equals(holder) ? (foundAt ?? now) : now;
}

/** Who holds which cards, the best hand first. `copies` go with `cards`. */
export function handsOf(
	cards: readonly HuntCardDoc[],
	copies: readonly (CardCopy | null)[],
	now: Date
): Hand[] {
	const byUser = new Map<string, Hand>();
	for (const [index, row] of cards.entries()) {
		const copy = copies[index];
		if (copy?.place !== "inventory") {
			continue;
		}
		const { steamId, userId } = copy;
		const got = heldSince(row, userId, now);
		const key = String(userId);
		const hand = byUser.get(key) ?? { cards: [], since: 0, steamId, userId };
		hand.cards.push(row.card);
		hand.since = Math.max(hand.since, got.getTime());
		byUser.set(key, hand);
	}
	return [...byUser.values()].sort(
		(a, b) =>
			b.cards.length - a.cards.length ||
			a.since - b.since ||
			String(a.userId).localeCompare(String(b.userId))
	);
}

/** The hands that can win: a banned player can't. */
export async function rankedHands(
	cards: readonly HuntCardDoc[],
	copies: readonly (CardCopy | null)[],
	now: Date,
	session?: mongoose.ClientSession
): Promise<Hand[]> {
	const hands = handsOf(cards, copies, now);
	const banned = await bannedAmong(hands, now, session);
	return hands.filter((_, index) => !banned[index]);
}
