// The two surfaces of the found-items inbox:
// - website: `listFound` (GET /api/inventory/found, read-only: derived awards
//   that were never recorded are listed with a virtual id) and `markFoundSeen`
//   (POST /api/inventory/found/seen, claims on "web");
// - game: `claimFoundForGame` (`items.found.claim` on join, claims on "game"
//   inside the event transaction).
import type { FoundItem, FoundSeenResponse } from "@hype/contracts/found";
import { FOUND_LIST_LIMIT } from "@hype/contracts/found";
import { FoundEntryModel, mongoose } from "@hype/db";

import { claimFound, unseenEntries } from "./claim";
import type { DerivedAward } from "./derived";
import {
	derivedId,
	pendingDerivedAwards,
	recordDerivedAwards,
} from "./derived";
import type { ClientSession, FoundEntryLean, FoundOwner } from "./types";
import type { FoundRow } from "./view";
import { toFoundItems } from "./view";

const entryRow = (e: FoundEntryLean): FoundRow => ({
	from: e.from ?? null,
	id: String(e._id),
	method: e.method,
	ref: { id: e.ref.id, itemId: e.itemId ?? null, kind: e.ref.kind },
});

const derivedRow = (a: DerivedAward): FoundRow => ({
	id: derivedId(a),
	method: "legacy",
	ref: { id: a.id, itemId: a.itemId, kind: a.kind },
});

/** Unseen items of the player, oldest first (derived awards first), at most 50. */
export async function listFound(owner: FoundOwner): Promise<FoundItem[]> {
	const derived = await pendingDerivedAwards(owner);
	const entries = await unseenEntries(
		owner.userId,
		Math.max(0, FOUND_LIST_LIMIT - derived.length)
	);
	return await toFoundItems([
		...derived.slice(0, FOUND_LIST_LIMIT).map(derivedRow),
		...entries.map(entryRow),
	]);
}

/**
 * The website saw these: claim them on "web". A derived id is recorded first
 * (only when the player owns that award now) and then claimed like any entry,
 * so a game that recorded it meanwhile keeps it.
 */
export async function markFoundSeen(
	owner: FoundOwner,
	ids: readonly string[],
	now: Date = new Date()
): Promise<FoundSeenResponse> {
	const wanted = new Set(ids);
	const derived = [...wanted].some((id) => id.startsWith("derived:"))
		? (await pendingDerivedAwards(owner)).filter((a) =>
				wanted.has(derivedId(a))
			)
		: [];
	await recordDerivedAwards(owner, derived);
	const derivedEntries = derived.length
		? await FoundEntryModel.find(
				{
					method: "legacy",
					seenAt: null,
					userId: new mongoose.Types.ObjectId(String(owner.userId)),
					$or: derived.map((a) => ({ "ref.id": a.id, "ref.kind": a.kind })),
				},
				{ _id: 1 }
			).lean<{ _id: mongoose.Types.ObjectId }[]>()
		: [];
	const claimed = await claimFound(owner.userId, "web", {
		ids: [
			...[...wanted].filter((id) => !id.startsWith("derived:")),
			...derivedEntries.map((e) => String(e._id)),
		],
		now,
	});
	return { ids: claimed.map((e) => String(e._id)), seen: claimed.length };
}

/**
 * The player joined a server: record their pending derived awards, then claim
 * the oldest unseen entries on "game" in the event transaction.
 */
export async function claimFoundForGame(
	owner: FoundOwner,
	session?: ClientSession,
	now: Date = new Date()
): Promise<FoundItem[]> {
	await recordDerivedAwards(
		owner,
		await pendingDerivedAwards(owner, session),
		session
	);
	const claimed = await claimFound(owner.userId, "game", { now, session });
	return await toFoundItems(claimed.map(entryRow));
}
