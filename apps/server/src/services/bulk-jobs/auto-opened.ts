// Which chest gave what, of the chests that opened by themselves (#7029): the
// job keeps the best item per chest name until its chat line is sent, and the
// notice carries it, for the level-up panel in game and for the line that
// everyone on the server reads (#7055).
import { plainText } from "@hype/contracts/colour-codes";
import { shinyName } from "@hype/contracts/shiny";
import { unusualName } from "@hype/contracts/unusual-effects";
import { GamePresenceModel } from "@hype/db";
import type { AutoOpenedNotice } from "@hype/game-contract";

import { bestDrop, byWorth, tallyDrops } from "./drops";
import type { BulkGain, ObjectId, OpenedFrom, Session } from "./types";

/** Chest names one notice lists, the best item first. */
const LISTED = 8;
/** A longer name goes without what it has in brackets at its end. */
const NAME_LONG = 80;
const BRACKETS = /\s*[([][^()[\]]*[)\]]$/u;

/** A name as a line shows it: never cut in the middle (#7055). */
export function wholeName(name: string): string {
	const whole = plainText(name).trim();
	return whole.length > NAME_LONG
		? whole.replace(BRACKETS, "") || whole
		: whole;
}

/**
 * The game server the player is on. Everyone there reads the line of the
 * opening, so the line to all servers about the same item skips it.
 */
export async function serverOf(
	steamId: string,
	session: Session
): Promise<ObjectId | null> {
	const row = await GamePresenceModel.findOne(
		{ endedAt: null, steamId },
		{ serverId: 1 },
		{ session, sort: { startedAt: -1 } }
	).lean<{ serverId?: ObjectId }>();
	return row?.serverId ?? null;
}

/** `known` with what one group gave. A bonus is an item more, not a chest more. */
export function addOpened(
	known: readonly OpenedFrom[],
	gains: readonly BulkGain[]
): OpenedFrom[] {
	const all = new Map(known.map((entry) => [entry.name, entry]));
	for (const gain of gains) {
		if (!gain.from) {
			continue;
		}
		const before = all.get(gain.from);
		const best = bestDrop(before?.best ?? null, tallyDrops([gain]));
		if (best) {
			all.set(gain.from, {
				best,
				given: (before?.given ?? 0) + 1,
				name: gain.from,
				qty: (before?.qty ?? 0) + (gain.bonus ? 0 : 1),
			});
		}
	}
	return [...all.values()];
}

/** `opened` of the notice: the chest with the best item first. */
export const openedItems = (
	opened: readonly OpenedFrom[]
): AutoOpenedNotice["opened"]["items"] =>
	[...opened]
		.sort((a, b) => byWorth(a.best, b.best))
		.slice(0, LISTED)
		.map(({ best, given, name, qty }) => ({
			from: wholeName(name),
			given,
			name: shinyName(
				best.shiny,
				unusualName(best.unusual, wholeName(best.item.name))
			),
			qty,
			quality: best.item.quality ?? "",
		}));

/** How many items came out besides the best one. */
export const moreThanBest = (opened: readonly OpenedFrom[]): number =>
	Math.max(0, opened.reduce((sum, { given }) => sum + given, 0) - 1);
