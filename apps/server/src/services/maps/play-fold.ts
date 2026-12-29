// The numbers every player of a map shares, outside the event transaction
// (titantf/titan#4612). A minute of play used to `$inc` the map's one row of
// the day and touch the map's own row inside each player's transaction: the
// players of one map lost a WriteConflict to each other and ran their whole
// event again.
//
// Now the event only inserts a `MapPlayDelta` row next to the player's own
// numbers (inserts never conflict). A few seconds later the fold adds all
// pending rows in one short transaction and deletes exactly those rows, so a
// row is either pending or counted, never both. An event that is undone or
// sent twice leaves no second row. Two API processes that fold at once
// conflict with each other only, and the loser tries again. The job
// `game-maps-fold` counts what a restart left behind.
import {
	MapDayModel,
	MapEntryModel,
	MapPlayDeltaModel,
	type mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logGameError } from "../game/core/log";
import { dayKey, mapKey, opts } from "./keys";

/** Rows folded per transaction (a backlog drains over several folds). */
export const MAP_FOLD_BATCH = 1000;
/** How long pending rows wait, so one fold takes those of every player. */
export const MAP_FOLD_DELAY_MS = 5000;

/** What one event adds to the shared numbers of a map. */
export interface MapPlay {
	/** `MapDay` counters by path, as in `$inc` ("classes.scout.seconds"). */
	add: Record<string, number>;
	/** Humans on the server, for the day's highest number. */
	peakPlayers?: number;
}

export interface MapPlayRow {
	add: { delta: number; key: string }[];
	at: Date;
	mapName: string;
	peakPlayers: number;
}

interface DaySum {
	add: Record<string, number>;
	day: string;
	mapName: string;
	peakPlayers: number;
}

interface MapSum {
	/** Of the oldest row: a map nobody saw before is added then. */
	firstAt: Date;
	lastAt: Date;
	mapName: string;
}

/** Note what an event adds, in its own transaction. */
export async function noteMapPlay(
	map: string,
	at: Date,
	{ add, peakPlayers = 0 }: MapPlay,
	session: mongoose.ClientSession | null
): Promise<void> {
	await MapPlayDeltaModel.create(
		[
			{
				add: Object.entries(add).map(([key, delta]) => ({ delta, key })),
				at,
				mapName: mapKey(map),
				peakPlayers,
			},
		],
		opts(session)
	);
}

/** The rows (oldest first) as one sum per map and day, and one per map. */
export function sumMapPlay(rows: readonly MapPlayRow[]): {
	days: DaySum[];
	maps: MapSum[];
} {
	const days = new Map<string, DaySum>();
	const maps = new Map<string, MapSum>();
	for (const { add, at, mapName, peakPlayers } of rows) {
		const map = maps.get(mapName) ?? { firstAt: at, lastAt: at, mapName };
		map.lastAt = at > map.lastAt ? at : map.lastAt;
		maps.set(mapName, map);

		const day = dayKey(at);
		const key = `${day} ${mapName}`;
		const sum = days.get(key) ?? { add: {}, day, mapName, peakPlayers: 0 };
		for (const entry of add) {
			sum.add[entry.key] = (sum.add[entry.key] ?? 0) + entry.delta;
		}
		sum.peakPlayers = Math.max(sum.peakPlayers, peakPlayers);
		days.set(key, sum);
	}
	return { days: [...days.values()], maps: [...maps.values()] };
}

/** Add up to MAP_FOLD_BATCH pending rows to the maps and their days. */
const foldBatch = (): Promise<number> =>
	withTransaction(async (session) => {
		const rows = await MapPlayDeltaModel.find(
			{},
			{ add: 1, at: 1, mapName: 1, peakPlayers: 1 },
			{ session }
		)
			.sort({ _id: 1 })
			.limit(MAP_FOLD_BATCH)
			.lean<(MapPlayRow & { _id: mongoose.Types.ObjectId })[]>();
		if (rows.length === 0) {
			return 0;
		}
		const { days, maps } = sumMapPlay(rows);
		await MapEntryModel.bulkWrite(
			maps.map(({ firstAt, lastAt, mapName }) => ({
				updateOne: {
					filter: { name: mapName },
					update: {
						$max: { lastPlayedAt: lastAt },
						$setOnInsert: { addedAt: firstAt, name: mapName },
					},
					upsert: true,
				},
			})),
			{ ordered: true, session }
		);
		await MapDayModel.bulkWrite(
			days.map(({ add, day, mapName, peakPlayers }) => ({
				updateOne: {
					filter: { day, mapName },
					update: { $inc: add, $max: { peakPlayers } },
					upsert: true,
				},
			})),
			{ ordered: true, session }
		);
		await MapPlayDeltaModel.deleteMany(
			{ _id: { $in: rows.map((row) => row._id) } },
			{ session }
		);
		return rows.length;
	});

/** Add every pending row to its map and day. Returns how many there were. */
export async function foldMapPlay(): Promise<number> {
	let folded = 0;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: one batch after the other, they write the same rows
		const count = await foldBatch();
		folded += count;
		if (count < MAP_FOLD_BATCH) {
			return folded;
		}
	}
}

let timer: ReturnType<typeof setTimeout> | null = null;
let folding = false;

async function foldNow(): Promise<void> {
	timer = null;
	if (folding) {
		// The one that runs may be past the newest rows: look again after it.
		foldMapPlayLater();
		return;
	}
	folding = true;
	try {
		await foldMapPlay();
	} catch (error) {
		logGameError("[maps] adding up play failed", error);
	} finally {
		folding = false;
	}
}

/**
 * Fold soon, without making the caller wait: a server's next event waits for
 * the work after a commit. One timer at most, for everything that comes in
 * until it fires.
 */
export function foldMapPlayLater(): void {
	if (timer) {
		return;
	}
	timer = setTimeout(foldNow, MAP_FOLD_DELAY_MS);
	timer.unref?.();
}

/** Take back the planned fold, so a test decides when rows are counted. */
export function cancelMapFoldForTests(): void {
	if (timer) {
		clearTimeout(timer);
		timer = null;
	}
}
