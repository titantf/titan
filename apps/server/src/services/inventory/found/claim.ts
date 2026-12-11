// Claiming found entries: the website (`POST /api/inventory/found/seen`) and
// the game (`items.found.claim` on join) both go through `claimFound`. One
// `updateMany` with a fresh claim id under a `seenAt: null` filter, then a
// read by that claim id: each entry is claimed by exactly one call, so it is
// shown on the website or in game, never both. Callers show only what their
// claim returned.
import type { FoundSurface } from "@hype/contracts/found";
import { FOUND_LIST_LIMIT } from "@hype/contracts/found";
import { FoundEntryModel, mongoose } from "@hype/db";
import { isObjectIdString } from "@hype/db/lib/text";

import type { ClientSession, FoundEntryLean, Id } from "./types";

const sessionOpt = (session?: ClientSession) => (session ? { session } : {});

/** Unseen entries of a player, oldest first. */
export function unseenEntries(
	userId: Id,
	limit: number = FOUND_LIST_LIMIT,
	session?: ClientSession
): Promise<FoundEntryLean[]> {
	return FoundEntryModel.find(
		{ seenAt: null, userId },
		null,
		sessionOpt(session)
	)
		.sort({ createdAt: 1, _id: 1 })
		.limit(limit)
		.lean<FoundEntryLean[]>()
		.exec();
}

export interface ClaimOptions {
	/** Entry ids to claim (the caller's own only); omitted = the oldest unseen. */
	ids?: readonly string[];
	limit?: number;
	now?: Date;
	session?: ClientSession;
}

/**
 * Mark entries seen on `surface` and return exactly the ones this call
 * claimed (oldest first). Ids of other players and already seen entries are
 * skipped silently.
 */
export async function claimFound(
	userId: Id,
	surface: FoundSurface,
	{
		ids,
		limit = FOUND_LIST_LIMIT,
		now = new Date(),
		session,
	}: ClaimOptions = {}
): Promise<FoundEntryLean[]> {
	const owner = new mongoose.Types.ObjectId(String(userId));
	let targets: mongoose.Types.ObjectId[];
	if (ids) {
		targets = [...new Set(ids)]
			.filter(isObjectIdString)
			.slice(0, limit)
			.map((id) => new mongoose.Types.ObjectId(id));
	} else {
		const oldest = await unseenEntries(owner, limit, session);
		targets = oldest.map((e) => e._id);
	}
	if (targets.length === 0) {
		return [];
	}
	const claimId = new mongoose.Types.ObjectId();
	const res = await FoundEntryModel.updateMany(
		{ _id: { $in: targets }, seenAt: null, userId: owner },
		{ $set: { claimId, seenAt: now, seenOn: surface } },
		sessionOpt(session)
	);
	if (res.modifiedCount === 0) {
		return [];
	}
	return await FoundEntryModel.find({ claimId }, null, sessionOpt(session))
		.sort({ createdAt: 1, _id: 1 })
		.lean<FoundEntryLean[]>()
		.exec();
}
