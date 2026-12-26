// "Interested" (#1922): the one notice everybody gets when enough players want
// to play the same thing.
import { INTERESTED_NOTICE, parseInterested } from "@hype/contracts/interested";
import { NotificationModel, ServerInterestModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../../lib/request-log";
import { findPlace, isPlaying, joinHref, type Place } from "./places";
import { loadWants } from "./wants";
import { stillWanting } from "./wants-rules";

/** Who waits in the queue or in a party for it: they count, untold. */
async function othersOf(
	target: string,
	place: Place,
	now: Date
): Promise<string[]> {
	const wants = (await loadWants(now, { key: target })).get(target) ?? [];
	return stillWanting(wants, (steamId) => isPlaying(place, steamId)).flatMap(
		({ by, userId }) => (by.size === 1 && by.has("pick") ? [] : [userId])
	);
}

/**
 * Tells everybody who pressed and was not told yet, once enough players want
 * it; returns how many. Who presses after that gets theirs right away. The
 * mark on the rows and the notices commit together: of two requests that
 * arrive at the same moment one has to try again, and then finds everybody
 * told.
 */
export async function tellWhenEnough(
	target: string,
	place: Place,
	now: Date
): Promise<number> {
	const others = await othersOf(target, place, now);
	return await withTransaction(async (session) => {
		const rows = await ServerInterestModel.find(
			{ expiresAt: { $gt: now }, target },
			{ toldAt: 1, userId: 1 },
			{ session }
		).lean();
		const waiting = rows.filter((row) => !row.toldAt);
		const count = new Set([...rows.map((row) => String(row.userId)), ...others])
			.size;
		if (count < place.needed || waiting.length === 0) {
			return 0;
		}
		await ServerInterestModel.updateMany(
			{ _id: { $in: waiting.map((row) => row._id) }, toldAt: null },
			{ $set: { toldAt: now } },
			{ session }
		);
		await NotificationModel.insertMany(
			waiting.map((row) => ({
				category: "activity",
				message: `${count} players want to play now. Press Join to go there.`,
				payload: { href: joinHref(target), target },
				recipientId: row.userId,
				title: `Enough players for ${place.title}`,
				type: INTERESTED_NOTICE,
			})),
			{ session }
		);
		return waiting.length;
	});
}

/**
 * A party or the queue has more players for it now: maybe that is enough.
 * What the player did is saved already, so a failure here is only logged.
 */
export async function tellAfter(
	key: string | null | undefined,
	now: Date
): Promise<void> {
	const target = key ? parseInterested(key) : null;
	if (!(key && target)) {
		return;
	}
	try {
		const waits = await ServerInterestModel.exists({
			expiresAt: { $gt: now },
			target: key,
			toldAt: null,
		});
		const place = waits && (await findPlace(target, now));
		if (place) {
			await tellWhenEnough(key, place, now);
		}
	} catch (error) {
		logEvent("error", {
			action: "servers.interested.tell",
			error: error instanceof Error ? error.message : String(error),
			target: key,
		});
	}
}
