// Which server boosts count (titantf/titan#429): the member's Titan+ is active
// now and the server is listed. Nothing is written when Titan+ ends or a
// server is hidden, so a boost sleeps and wakes by itself.
import { boostXpEndsAt } from "@hype/contracts/server-boosts-rules";
import {
	GameServerModel,
	type mongoose,
	ProfileModel,
	ServerBoostModel,
} from "@hype/db";

import { LISTED_SERVERS } from "../servers-live";

type ObjectId = mongoose.Types.ObjectId;

export interface CountingBoost {
	id: string;
	placedAt: Date;
	serverId: string;
	userId: string;
}

/**
 * Boosts on `serverIds` whose member has Titan+ at `now`, newest first. The
 * caller passes listed servers. One query at a time: the game API calls it
 * inside a transaction.
 */
export async function countingBoosts(
	serverIds: readonly ObjectId[],
	now: Date
): Promise<CountingBoost[]> {
	if (serverIds.length === 0) {
		return [];
	}
	const rows = await ServerBoostModel.find({
		// A game event can be older than a boost: it does not count for it.
		placedAt: { $lte: now },
		serverId: { $in: [...serverIds] },
	})
		.select({ placedAt: 1, serverId: 1, userId: 1 })
		.sort({ placedAt: -1, _id: -1 })
		.lean();
	if (rows.length === 0) {
		return [];
	}
	const members = await ProfileModel.find({
		plusUntil: { $gt: now },
		userId: { $in: rows.map((row) => row.userId) },
	})
		.select({ userId: 1 })
		.lean();
	const awake = new Set(members.map((member) => String(member.userId)));
	return rows
		.filter((row) => awake.has(String(row.userId)))
		.map((row) => ({
			id: String(row._id),
			placedAt: row.placedAt,
			serverId: String(row.serverId),
			userId: String(row.userId),
		}));
}

export interface ServerBoostNow {
	/** The boosts that count: they add up to the level (#6311). */
	boosts: CountingBoost[];
	/** When the extra XP ends, in ms; null while there is none. */
	xpEndsAt: number | null;
}

/** The boosts of one server for the game; none on a server that is not listed. */
export async function serverBoostNow(
	serverId: ObjectId,
	now: Date
): Promise<ServerBoostNow> {
	const boosts = await countingBoosts([serverId], now);
	const listed =
		boosts.length > 0 &&
		(await GameServerModel.exists({ _id: serverId, ...LISTED_SERVERS }));
	if (!listed) {
		return { boosts: [], xpEndsAt: null };
	}
	const end = boostXpEndsAt(
		boosts.map((boost) => boost.placedAt),
		now
	);
	return { boosts, xpEndsAt: end?.getTime() ?? null };
}
