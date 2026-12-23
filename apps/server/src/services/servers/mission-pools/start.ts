// The first mission pool for all servers (titantf/titan#1488), made once by
// ./import or by the first mission approved for all servers (./add). It has
// every installed mission on, which is what servers play without any pool, so
// making it changes nothing about what plays.
import {
	MISSION_POOL_NAME_MAX,
	type MissionPoolEntry,
} from "@hype/contracts/staff-mission-pools";
import { MissionPoolModel, mongoose } from "@hype/db";

import { type MissionPoolDoc, SHIPPED_MISSIONS } from "./lookup";

/** What staff call the place of the pool for all, and its first pool. */
export const ALL_SERVERS = "All servers";

const startEntries = (): MissionPoolEntry[] =>
	SHIPPED_MISSIONS.map(({ map, name }) => ({
		map,
		mission: name,
		on: true,
		weight: 1,
	}));

/** The pool for all servers as it starts; not stored yet. */
export const startPool = (
	pools: readonly MissionPoolDoc[],
	now = new Date()
): MissionPoolDoc => ({
	_id: new mongoose.Types.ObjectId(),
	description: "Plays on every server. Started with every installed mission.",
	entries: startEntries(),
	forAll: true,
	name: freeName(ALL_SERVERS, pools),
	revision: 1,
	serverIds: [],
	templateIds: [],
	updatedAt: now,
});

/** `name`, or `name 2`, `name 3` when a pool has it, whatever the case. */
export function freeName(
	name: string,
	pools: readonly MissionPoolDoc[]
): string {
	const used = new Set(pools.map((pool) => pool.name.toLowerCase()));
	const base = name.trim().slice(0, MISSION_POOL_NAME_MAX).trim();
	let out = base;
	for (let n = 2; used.has(out.toLowerCase()); n += 1) {
		const end = ` ${n}`;
		out = `${base.slice(0, MISSION_POOL_NAME_MAX - end.length).trim()}${end}`;
	}
	return out;
}

export async function insertPool(
	{ updatedAt: _updatedAt, ...row }: MissionPoolDoc,
	session: mongoose.ClientSession
): Promise<void> {
	await MissionPoolModel.create([row], { session });
}
