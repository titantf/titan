// One-off for titantf/titan#3721: points of map tasks that got lost after a map
// change. From 22 to 27 December a player with more open tasks than the game
// takes kept the list for the map they joined on, so tasks of the next map got
// nothing. The saved waves of those visits prove some of it; that comes back
// here, and nothing else does.
//
// The pairs of player and task were worked out once, from the map history of
// the servers and the saved waves of the visit, and are a fixed list
// (./map-change-pairs.ts). Points are added, so each pair leaves a record in
// `data_migrations` in the same transaction: with it a pair never counts twice.
// They go through the counter a server's points go through, so nothing goes
// over a goal and a task that gets done pays as always.
//
// To undo: a record has the row and its points and status from before.
// Run by jobs/pkg-challenges.ts.
import { createHash } from "node:crypto";
import {
	ChallengeModel,
	ChallengeSetModel,
	mongoose,
	UserChallengeModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { getCounterPrefixHandler } from "../game/core/registry";
import { siteCtxIn } from "../game/core/site-ctx";
import { MAP_CHANGE_PAIRS } from "./map-change-pairs";

type Id = mongoose.Types.ObjectId;

export const MAP_CHANGE_REPAIR_ID = "map-change-3721";

/** Before the first of the visits. A task that changed later is left out. */
const VISITS_FROM = new Date("2026-12-22T04:15:00Z");

/** Points to add by `pairKey`, per pack. */
type MapChangePairs = Readonly<
	Record<string, Readonly<Record<string, number>>>
>;

/** What a pair leaves behind: enough to undo it. */
interface MapChangeRecord {
	_id: string;
	after: { progress: number; status: string };
	at: Date;
	before: { progress: number; status: string };
	pack: string;
	points: number;
	userChallengeId: Id;
	userId: Id;
}

interface MapChangeReport {
	/** Tasks the points finished. */
	done: number;
	/** Players with a task that went up. */
	players: number;
	/** Tasks that went up. */
	raised: number;
	/** Pairs that got nothing: finished since, or their task changed. */
	skipped: number;
}

/** The name of a row in the list: the repo is public, so never its id. */
export const pairKey = (userChallengeId: Id): string =>
	createHash("sha256")
		.update(String(userChallengeId))
		.digest("hex")
		.slice(0, 16);

const records = () =>
	mongoose.connection.collection<MapChangeRecord>("data_migrations");
const markers = () =>
	mongoose.connection.collection<MapChangeReport & { _id: string; at: Date }>(
		"data_migrations"
	);
const recordId = (key: string) => `${MAP_CHANGE_REPAIR_ID}:${key}`;

/** The open rows of the list whose task did not change, by their key. */
async function openRows(pairs: MapChangePairs): Promise<Map<string, Id>> {
	const wanted = new Set(Object.values(pairs).flatMap((p) => Object.keys(p)));
	const sets = await ChallengeSetModel.find(
		{ name: { $in: Object.keys(pairs) } },
		{ _id: 1 }
	).lean();
	const challenges = await ChallengeModel.find(
		{
			setId: { $in: sets.map((set) => set._id) },
			updatedAt: { $lt: VISITS_FROM },
		},
		{ _id: 1 }
	).lean();
	const found = new Map<string, Id>();
	const rows = UserChallengeModel.find(
		{
			challengeId: { $in: challenges.map((c) => c._id) },
			status: "active",
		},
		{ _id: 1 }
	)
		.lean()
		.cursor();
	for await (const { _id } of rows) {
		const key = pairKey(_id);
		if (wanted.has(key)) {
			found.set(key, _id);
		}
	}
	return found;
}

/** Adds the points of one pair, once. Nothing when its task is not open any more. */
async function giveBack(
	pack: string,
	key: string,
	points: number,
	rowId: Id,
	now: Date
): Promise<void> {
	const count = getCounterPrefixHandler("challenge");
	if (!count) {
		throw new Error("The game domains are not loaded");
	}
	await withTransaction(async (session) => {
		const _id = recordId(key);
		const row = await UserChallengeModel.findOne(
			{ _id: rowId, status: "active" },
			{ progress: 1, status: 1, userId: 1 },
			{ session }
		).lean();
		if (!row || (await records().findOne({ _id }, { session }))) {
			return;
		}
		const { progress, status, userId } = row;
		const ctx = await siteCtxIn(
			{
				ledgerRef: { id: rowId, type: "UserChallenge" },
				now,
				type: "site.challenges.mapChangeRepair",
				userId,
			},
			session
		);
		if (!ctx) {
			return;
		}
		const id = String(rowId);
		const counted = await count(
			ctx,
			[{ delta: points, key: `challenge:${id}`, parts: [id] }],
			{ from: now, to: now, verified: true }
		);
		const after = await UserChallengeModel.findById(
			rowId,
			{ progress: 1, status: 1 },
			{ session }
		).lean();
		// Its pack is over: nothing was added.
		if (!after || (counted?.ignored?.length ?? 0) > 0) {
			return;
		}
		await records().insertOne(
			{
				_id,
				after: { progress: after.progress, status: after.status },
				at: now,
				before: { progress, status },
				pack,
				points,
				userChallengeId: rowId,
				userId,
			},
			{ session }
		);
	});
}

/**
 * Gives every pair its points and writes a marker with the result; every call
 * after it is a single read (null). A run that stops halfway is taken up by the
 * next one.
 */
export async function repairMapChangeOnce({
	now = new Date(),
	pairs = MAP_CHANGE_PAIRS,
	signal,
}: {
	now?: Date;
	pairs?: MapChangePairs;
	signal?: AbortSignal;
} = {}): Promise<MapChangeReport | null> {
	if (await markers().findOne({ _id: MAP_CHANGE_REPAIR_ID })) {
		return null;
	}
	const rows = await openRows(pairs);
	const list = Object.entries(pairs).flatMap(([pack, of]) =>
		Object.entries(of).map(([key, points]) => ({ key, pack, points }))
	);
	for (const { key, pack, points } of list) {
		signal?.throwIfAborted();
		const rowId = rows.get(key);
		if (rowId) {
			// biome-ignore lint/performance/noAwaitInLoops: a one-off, one task at a time
			await giveBack(pack, key, points, rowId, now);
		}
	}
	// From the records, so what a run before this one gave is in it too.
	const given = await records()
		.find({ _id: { $in: list.map(({ key }) => recordId(key)) } })
		.toArray();
	const report: MapChangeReport = {
		done: given.filter(({ after }) => after.status === "completed").length,
		players: new Set(given.map(({ userId }) => String(userId))).size,
		raised: given.length,
		skipped: list.length - given.length,
	};
	await markers()
		.insertOne({ _id: MAP_CHANGE_REPAIR_ID, at: now, ...report })
		.catch((error: unknown) => {
			// Another replica was done first.
			if (!isDuplicateKeyError(error)) {
				throw error;
			}
		});
	return report;
}
