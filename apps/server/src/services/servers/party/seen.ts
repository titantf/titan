// Signs of life of a party's members (titantf/titan#2202). The game's session
// events call this too, so it needs little else.
import { type mongoose, PartyModel } from "@hype/db";

import { shortLivedWrite } from "../../../lib/short-lived-write";
import { memberOf, type PartyRow, type Playing } from "./rules";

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
			{
				arrayFilters: [{ "one.steamId": { $in: steamIds } }],
				...shortLivedWrite(),
			}
		);
	}
}

/**
 * The same for everybody on one server, in whatever party they are. Their
 * server asks for them, so a party that nobody opens on the website lasts too.
 */
export async function noteOnServer(
	steamIds: readonly string[],
	now: Date
): Promise<void> {
	if (steamIds.length === 0) {
		return;
	}
	const seenAt = { $lt: new Date(now.getTime() - PLAYING_EVERY_MS) };
	const on = { $in: steamIds };
	await PartyModel.updateMany(
		{ members: { $elemMatch: { seenAt, steamId: on } } },
		{ $set: { expiresAt: keptUntil(now), "members.$[one].seenAt": now } },
		{
			arrayFilters: [{ "one.seenAt": seenAt, "one.steamId": on }],
			...shortLivedWrite(),
		}
	);
}

/**
 * The party with the member as seen now. The same party when that was noted a
 * moment ago: then there is nothing to write (`noteSeen`).
 */
export function seenNow(
	party: PartyRow,
	userId: mongoose.Types.ObjectId,
	now: Date
): PartyRow {
	const member = memberOf(party, userId);
	if (!member || member.seenAt.getTime() >= now.getTime() - SEEN_EVERY_MS) {
		return party;
	}
	return {
		...party,
		members: party.members.map((one) =>
			one === member ? { ...one, seenAt: now } : one
		),
	};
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
		{ $set: { expiresAt: keptUntil(now), "members.$.seenAt": now } },
		shortLivedWrite()
	);
}
