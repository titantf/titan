// Signs of life of a party's members (titantf/titan#2202). The game's session
// events call this too, so it needs the model alone.
import { type mongoose, PartyModel } from "@hype/db";

import type { PartyRow, Playing } from "./rules";

/** Nobody heard of for this long: the database clears the party. */
const KEPT_MS = 6 * 60 * 60_000;
/** An open page asks every few seconds; the party notes it this often. */
const SEEN_EVERY_MS = 15_000;
/** Who plays is noted this often, for the moment their server stops. */
const PLAYING_EVERY_MS = 60_000;

export const keptUntil = (now: Date) => new Date(now.getTime() + KEPT_MS);

/**
 * Members on a server of ours are there, with or without an open page. Without
 * this a server that stops would put out whoever joined it long ago.
 */
export async function notePlaying(
	{ _id, members }: Pick<PartyRow, "_id" | "members">,
	playing: Playing,
	now: Date
): Promise<void> {
	const before = now.getTime() - PLAYING_EVERY_MS;
	const steamIds = members
		.filter(
			({ seenAt, steamId }) => playing.has(steamId) && seenAt.getTime() < before
		)
		.map(({ steamId }) => steamId);
	if (steamIds.length > 0) {
		await PartyModel.updateOne(
			{ _id },
			{ $set: { expiresAt: keptUntil(now), "members.$[one].seenAt": now } },
			{ arrayFilters: [{ "one.steamId": { $in: steamIds } }] }
		);
	}
}

/** A member's page is open, or they joined or left a server. */
export async function noteSeen(
	who: { steamId: string } | { userId: mongoose.Types.ObjectId },
	now: Date
): Promise<void> {
	await PartyModel.updateOne(
		{
			members: {
				$elemMatch: {
					...who,
					seenAt: { $lt: new Date(now.getTime() - SEEN_EVERY_MS) },
				},
			},
		},
		{ $set: { expiresAt: keptUntil(now), "members.$.seenAt": now } }
	);
}
