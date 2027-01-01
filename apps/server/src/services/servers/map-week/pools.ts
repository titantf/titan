// The map of the week in the map pools (titantf/titan#377). It goes in and out
// through a normal save of the pool, so the servers read it like any other
// edit: from their next map on, with no map change and no restart. What was
// done is written in the same transaction, so a pool gets the map once and
// loses only the entry that was put in: other edits of staff stay.
import { heldMap } from "@hype/contracts/held-maps";
import {
	type PoolMap,
	playedMaps,
	poolEntryKey,
} from "@hype/contracts/staff-map-pools";
import {
	GameServerModel,
	MapPoolModel,
	MapPoolServerModel,
	MapWeekModel,
	type MapWeekPoolRow,
	type MapWeekRow,
	type mongoose,
} from "@hype/db";

import { isDomainError } from "../../../lib/errors";
import { logStaffAction } from "../../admin/logs";
import { liveHostnames } from "../live-names";
import { groupFor } from "../map-adds/step-pools";
import { getPool, type LogSave, POOL_CHANGED, savePool } from "../map-pools";
import { poolCatalog } from "../map-pools/pool-catalog";
import { templatesByServer } from "../templates/lookup";
import { poolOf } from "../templates/resolve";
import { serversWithMap } from "./files";
import {
	fileRefusal,
	isEntryOf,
	type PoolServerName,
	poolRefusal,
} from "./fits";
import { MAP_WEEK_ACTOR } from "./pick";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

const SAVE_TRIES = 3;
const NOT_FOUND = 404;
const STAFF_CHANGED =
	"Staff took it out or moved it, so the pool stays as it is.";
const MESSAGE_MAX = 400;

const log: LogSave = (text, session) =>
	logStaffAction(MAP_WEEK_ACTOR, text, { session });

/** Another run or a staff change was first: the save is taken back. */
class NotNeeded extends Error {}

interface PlayedPool {
	_id: Id;
	maps: PoolMap[];
	name: string;
	servers: (PoolServerName & { _id: Id })[];
}

const hasMap = (pool: PlayedPool, map: string): boolean =>
	pool.maps.some((entry) => isEntryOf(entry, map));

/** The pools servers that are switched on play, with those servers. */
async function playedPools(): Promise<PlayedPool[]> {
	const [links, servers, names, templates] = await Promise.all([
		MapPoolServerModel.find()
			.select("poolId serverId")
			.lean<{ poolId: Id | null; serverId: Id }[]>(),
		GameServerModel.find({ enabled: { $ne: false } })
			.select("address alias")
			.lean<{ _id: Id; address: string; alias?: string | null }[]>(),
		liveHostnames(),
		templatesByServer(),
	]);
	const own = new Map(
		links.map(({ poolId, serverId }) => [String(serverId), poolId])
	);
	const byPool = new Map<string, PlayedPool["servers"]>();
	for (const { _id, address, alias } of servers) {
		const id = String(_id);
		const played = poolOf(own.get(id), templates.get(id));
		if (played) {
			const key = String(played);
			const name = names.get(id) || alias || address;
			byPool.set(key, [...(byPool.get(key) ?? []), { _id, id, name }]);
		}
	}
	const pools = await MapPoolModel.find({ _id: { $in: [...byPool.keys()] } })
		.sort({ name: 1 })
		.select("maps name")
		.lean<Omit<PlayedPool, "servers">[]>();
	return pools.map((pool) => ({
		...pool,
		servers: byPool.get(String(pool._id)) ?? [],
	}));
}

type Note = Pick<MapWeekPoolRow, "group" | "message" | "state">;

/**
 * Writes down what happened to a pool. False when it is settled for this map
 * already, or the week has another map now.
 */
async function note(
	week: MapWeekRow,
	pool: { _id: Id; name: string },
	{ group, message, state }: Note,
	session?: Session
): Promise<boolean> {
	const entry = { map: week.map, poolId: pool._id };
	const options = session ? { session } : {};
	const { matchedCount } = await MapWeekModel.updateOne(
		{
			_id: week._id,
			map: week.map,
			pools: {
				$not: { $elemMatch: { ...entry, state: { $in: ["added", "had"] } } },
			},
		},
		{ $pull: { pools: entry } },
		options
	);
	if (matchedCount === 0) {
		return false;
	}
	await MapWeekModel.updateOne(
		{ _id: week._id, map: week.map },
		{
			$push: {
				pools: {
					...entry,
					at: new Date(),
					group,
					message: message.slice(0, MESSAGE_MAX),
					name: pool.name,
					state,
				},
			},
		},
		options
	);
	return true;
}

/** Runs `save` again when somebody saved the pool in between. */
async function savedOnce(save: () => Promise<unknown>): Promise<boolean> {
	for (let tries = 1; ; tries += 1) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: read again after somebody else's save
			await save();
			return true;
		} catch (error) {
			if (error instanceof NotNeeded) {
				return false;
			}
			const changed = isDomainError(error) && error.code === POOL_CHANGED.code;
			if (!changed || tries >= SAVE_TRIES) {
				throw error;
			}
		}
	}
}

/** True when the map went in now. */
async function putIn(week: MapWeekRow, pool: PlayedPool): Promise<boolean> {
	let added = false;
	const saved = await savedOnce(async () => {
		const current = await getPool(String(pool._id));
		const { maps, revision } = current;
		const played = playedMaps(current);
		const isMap = (entry: PoolMap) => isEntryOf(entry, week.map);
		if (maps.some(isMap)) {
			added = false;
			await note(week, pool, {
				group: "",
				message: played.some(isMap)
					? "The pool has this map anyway."
					: "Staff switched this map off in the pool, so it stays off.",
				state: "had",
			});
			return;
		}
		const group = groupFor(played, week.map);
		added = true;
		await savePool(
			String(pool._id),
			revision,
			{ maps: [...maps, { group, map: week.map, offMissions: [] }] },
			async (text, session) => {
				const mine: Note = {
					group,
					message: "Added until the week ends.",
					state: "added",
				};
				if (!(await note(week, pool, mine, session))) {
					throw new NotNeeded();
				}
				await log(text, session);
			}
		);
	});
	return saved && added;
}

const settled = (week: MapWeekRow, poolId: Id) =>
	week.pools.find(
		(row) => row.map === week.map && String(row.poolId) === String(poolId)
	);

/**
 * Staff took this week's entry out of a pool by hand, or moved it to another
 * vote group: the pool is theirs, and the page stops saying the map is in it.
 */
async function leaveToStaff(
	week: MapWeekRow,
	pools: readonly PlayedPool[]
): Promise<void> {
	for (const pool of pools) {
		const row = settled(week, pool._id);
		if (
			row?.state === "added" &&
			!pool.maps.some((entry) => poolEntryKey(entry) === poolEntryKey(row))
		) {
			// biome-ignore lint/performance/noAwaitInLoops: rarely more than one
			await settle(week, row, { message: STAFF_CHANGED, state: "had" });
		}
	}
}

/**
 * Puts the week's map in every pool that can take it. `busy`: pools an older
 * map of the week is still in. Returns how many got it now.
 */
export async function addToPools(
	week: MapWeekRow,
	busy: ReadonlySet<string>,
	now: Date
): Promise<number> {
	const [pools, catalog] = await Promise.all([playedPools(), poolCatalog()]);
	await leaveToStaff(week, pools);
	const open = pools.filter((pool) => {
		const state = settled(week, pool._id)?.state;
		return !busy.has(String(pool._id)) && state !== "added" && state !== "had";
	});
	const without = open.filter((pool) => !hasMap(pool, week.map));
	const refusals = new Map(
		without.map((pool) => [pool, poolRefusal(week.map, pool.maps, catalog)])
	);
	const willing = without.filter((pool) => refusals.get(pool) === null);
	const files = await serversWithMap(
		week,
		willing.flatMap((pool) => pool.servers.map((server) => server._id)),
		now
	);
	let added = 0;
	for (const pool of open) {
		let refusal =
			refusals.get(pool) ??
			(hasMap(pool, week.map) ? null : fileRefusal(pool.servers, files));
		if (refusal === null) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one save after the other
				added += (await putIn(week, pool)) ? 1 : 0;
			} catch (error) {
				if (!isDomainError(error)) {
					throw error;
				}
				refusal = `The pool could not be saved: ${error.message}`;
			}
		}
		if (refusal !== null && refusal !== settled(week, pool._id)?.message) {
			await note(week, pool, { group: "", message: refusal, state: "skipped" });
		}
	}
	return added;
}

/** Marks an entry this module put in; false when it is not there any more. */
async function settle(
	week: MapWeekRow,
	row: MapWeekPoolRow,
	set: Partial<Pick<Note, "message" | "state">>,
	session?: Session
): Promise<boolean> {
	const { matchedCount } = await MapWeekModel.updateOne(
		{
			_id: week._id,
			pools: {
				$elemMatch: { map: row.map, poolId: row.poolId, state: "added" },
			},
		},
		{
			$set: {
				"pools.$.at": new Date(),
				"pools.$.message": (set.message ?? row.message).slice(0, MESSAGE_MAX),
				"pools.$.state": set.state ?? row.state,
			},
		},
		session ? { session } : {}
	);
	return matchedCount > 0;
}

/** False when the map is still in the pool: the next run tries again. */
async function takeOut(
	week: MapWeekRow,
	row: MapWeekPoolRow
): Promise<boolean> {
	const id = String(row.poolId);
	const mine = poolEntryKey(row);
	try {
		await savedOnce(async () => {
			const { maps, revision } = await getPool(id);
			const rest = maps.filter((entry) => poolEntryKey(entry) !== mine);
			if (rest.length === maps.length) {
				await settle(week, row, {
					message: STAFF_CHANGED,
					state: "removed",
				});
				return;
			}
			await savePool(id, revision, { maps: rest }, async (text, session) => {
				const out = { message: "It is out again.", state: "removed" } as const;
				if (!(await settle(week, row, out, session))) {
					throw new NotNeeded();
				}
				await log(text, session);
			});
		});
		return true;
	} catch (error) {
		if (!isDomainError(error)) {
			throw error;
		}
		if (error.status === NOT_FOUND) {
			await settle(week, row, {
				message: "The pool no longer exists.",
				state: "removed",
			});
			return true;
		}
		const message = `It could not be taken out yet: ${error.message}`;
		await settle(week, row, { message });
		return false;
	}
}

/**
 * Takes out every map that is in a pool as map of the week and should not be:
 * the week is over, staff picked another map, or the switch is off (`keep` is
 * null). Returns the pools it is still in.
 */
export async function takeOutOld(
	keep: MapWeekRow | null
): Promise<Set<string>> {
	const weeks = await MapWeekModel.find({ "pools.state": "added" }).lean<
		MapWeekRow[]
	>();
	const stuck = new Set<string>();
	for (const week of weeks) {
		for (const row of week.pools) {
			const stays =
				week._id === keep?._id && row.map === keep.map && !heldMap(row.map);
			if (row.state !== "added" || stays) {
				continue;
			}
			// biome-ignore lint/performance/noAwaitInLoops: one save after the other
			if (!(await takeOut(week, row))) {
				stuck.add(String(row.poolId));
			}
		}
	}
	return stuck;
}
