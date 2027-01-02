// What the star times of a mission start from while no server has read its robots
// for this team size and difficulty (#7008): the list of a mission with
// objectives, else its robots as another team size or difficulty had them, else
// the usual length of a mission of the servers' lists. The numbers are in
// @hype/game-contract (mvm-objective-times.ts).
import { type mongoose, NovusStarTimesModel } from "@hype/db";
import {
	isReadableLoad,
	type MvmListedTimes,
	type MvmLoad,
	normalLoad,
	objectiveStarTimes,
	objectiveTeamFactor,
	typicalStarTimes,
} from "@hype/game-contract";

import {
	catalogue,
	missionId,
	type SavedAs,
} from "../../stats/mission-records";
import type { TimeField } from "./mvm-times";

/** What is known of a mission besides its runs. */
export interface MissionFacts {
	id: string;
	tier?: string;
	waves: number | null;
}

/** Lists that cannot be read never take the star times down. */
export async function missionFacts(saved: SavedAs): Promise<MissionFacts> {
	const id = missionId(saved);
	const listed = (await catalogue().catch(() => null))?.get(id);
	return { id, tier: listed?.tier, waves: listed?.waves ?? null };
}

/** The star times a mission has before anybody played it, or null. */
export function listedTimes(
	{ id, tier, waves }: MissionFacts,
	teamSize: number
): MvmListedTimes | null {
	const times =
		objectiveStarTimes(id, teamSize) ??
		(tier !== undefined && waves
			? typicalStarTimes({ teamSize, tier, waves })
			: null);
	return times && { times, waves };
}

/** Runs of every team size count together for a mission with objectives: then a number. */
export const pooledFactor = (field: TimeField): number | null =>
	objectiveTeamFactor(missionId(field), field.teamSize);

/** The robots of a mission for one team size and difficulty. */
export interface SentLoad extends Omit<TimeField, "map" | "popfile"> {
	load?: MvmLoad;
}

/** Robots to work star times out from, and the team they were counted for. */
export interface TeamLoad {
	load: MvmLoad;
	teamSize: number;
}

/**
 * The robots as they were sent for another team size or difficulty. Without x1000
 * the servers' rules for the team size are known. With it the nearest team size
 * counts, its own upgrade list first.
 */
export function borrowedLoad(
	field: Omit<TimeField, "map" | "popfile">,
	sent: readonly SentLoad[]
): TeamLoad | null {
	const readable = sent.flatMap(({ load, ...of }) =>
		load && isReadableLoad(load) ? [{ ...of, load }] : []
	);
	if (!field.x1000) {
		const [any] = readable;
		return any
			? {
					load: normalLoad(any.load.waves, field.teamSize),
					teamSize: field.teamSize,
				}
			: null;
	}
	const apart = (one: SentLoad) =>
		Math.abs(one.teamSize - field.teamSize) +
		(Boolean(one.extendedUpgrades) === Boolean(field.extendedUpgrades)
			? 0
			: 100);
	const [nearest] = readable
		.filter((one) => one.x1000)
		.sort((a, b) => apart(a) - apart(b) || a.teamSize - b.teamSize);
	return nearest ?? null;
}

/** Star time rows with robots read for one mission. */
const MAX_LOADS = 100;

/** Every row with robots of a mission, by the names it was saved under. */
export const sentLoads = (
	names: readonly SavedAs[],
	session?: mongoose.ClientSession
): Promise<(SavedAs & SentLoad)[]> =>
	NovusStarTimesModel.find(
		{
			$or: names.map(({ map, popfile }) => ({ map, popfile })),
			load: { $type: "object" },
		},
		{
			_id: 0,
			extendedUpgrades: 1,
			load: 1,
			map: 1,
			popfile: 1,
			teamSize: 1,
			x1000: 1,
		}
	)
		.sort({ teamSize: 1, x1000: 1 })
		.limit(MAX_LOADS * names.length)
		.session(session ?? null)
		.lean<(SavedAs & SentLoad)[]>();
