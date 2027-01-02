// The stars of the MvM records (#1893): how fast a mission and its waves must
// be for each star count, for the site and the game servers (#1913), and the
// best stars of a player. The star times themselves are worked out in
// services/game/presentation-gamemodes/mvm-star-times.ts.
import type {
	MissionStars,
	MyMissionStars,
} from "@hype/contracts/mission-stars";
import {
	MISSION_TIME_GROUPS,
	type MissionBestStars,
	type MissionTimeGroup,
	missionTimeGroup,
	openingGroup,
} from "@hype/contracts/mission-times";
import {
	NovusMissionCompletionModel,
	NovusStarRewardModel,
	NovusStarTimesModel,
} from "@hype/db";
import { MVM_RATING } from "@hype/game-contract";

import { notFound } from "../../lib/http";
import {
	listedTimes,
	missionFacts,
} from "../game/presentation-gamemodes/mvm-star-start";
import { starPlansOf } from "../game/presentation-gamemodes/mvm-star-times";
import { NOT_AFK } from "../game/presentation-gamemodes/mvm-times";
import { cached, STALE_MS } from "./cache";
import {
	catalogue,
	mapKey,
	missionId,
	missionRecords,
	RANKED,
	type SavedAs,
} from "./mission-records";

const CACHE_MS = 60_000;
const STARRED_CACHE_MS = 5 * 60_000;
/** Mission and difficulty pairs read. */
const MAX_PAIRS = 5000;

type Row<T = unknown> = T & {
	_id: SavedAs & { extended: boolean; x1000: boolean };
};

const PAIR = {
	extended: { $eq: ["$extendedUpgrades", true] },
	map: "$map",
	popfile: "$popfile",
	x1000: { $eq: ["$x1000", true] },
} as const;

/** A mission with star times, or with clears on the way to them. */
export interface Starred {
	/** The difficulties whose star times come from its robots or its clears. */
	groups: Set<MissionTimeGroup>;
	map: string;
	/** Every way its star times name it. */
	savedAs: SavedAs[];
}

/** Every mission with something saved for its star times, by id. */
export const starredMissions = (): Promise<Map<string, Starred>> =>
	cached(
		"mission-stars:missions",
		STARRED_CACHE_MS,
		async () => {
			const rows = await NovusStarTimesModel.aggregate<Row<{ known: boolean }>>(
				[
					{
						$match: {
							$or: [{ load: { $exists: true } }, { clears: { $gt: 0 } }],
						},
					},
					{
						$group: {
							_id: PAIR,
							known: {
								$max: {
									$or: [
										{ $gte: ["$clears", MVM_RATING.clearsNeeded] },
										{ $eq: [{ $type: "$load" }, "object"] },
									],
								},
							},
						},
					},
					{ $limit: MAX_PAIRS },
				]
			);
			const out = new Map<string, Starred>();
			for (const {
				_id: { extended, map, popfile, x1000 },
				known,
			} of rows) {
				const id = missionId({ map, popfile });
				const found: Starred = out.get(id) ?? {
					groups: new Set(),
					map: mapKey(map),
					savedAs: [],
				};
				out.set(id, found);
				if (known) {
					found.groups.add(missionTimeGroup(x1000, extended));
				}
				if (
					!found.savedAs.some((s) => s.map === map && s.popfile === popfile)
				) {
					found.savedAs.push({ map, popfile });
				}
			}
			return out;
		},
		STALE_MS
	);

const NORMAL = missionTimeGroup(false, false);

/**
 * The difficulties to pick from: those with robots or clears, and normal, which
 * every mission of the servers' lists has star times for (#7008).
 */
async function starGroups(id: string, map: string, stars?: Starred) {
	const facts = await missionFacts({ map, popfile: id });
	return MISSION_TIME_GROUPS.filter(
		(group) =>
			stars?.groups.has(group) ||
			(group === NORMAL && listedTimes(facts, 1) !== null)
	);
}

/**
 * The star times of a mission at one difficulty, per team size. Without a
 * difficulty it is the one the mission's board opens with.
 */
export async function missionStars(wanted: {
	extended?: boolean;
	mission: string;
	team?: number;
	x1000?: boolean;
}): Promise<MissionStars> {
	const id = missionId({ map: "", popfile: wanted.mission });
	const [records, starred, listed] = await Promise.all([
		missionRecords(),
		starredMissions(),
		catalogue(),
	]);
	const record = records.get(id);
	const stars = starred.get(id);
	const map = record?.map ?? stars?.map ?? listed.get(id)?.map;
	if (map === undefined) {
		throw notFound("No such mission");
	}
	const { best, extended, x1000 } =
		record && wanted.x1000 === undefined && wanted.extended === undefined
			? openingGroup(record)
			: missionTimeGroup(wanted.x1000, wanted.extended);
	const teams = await cached(
		`mission-stars:${id}:${best}:${wanted.team ?? "all"}`,
		CACHE_MS,
		() =>
			starPlansOf(stars?.savedAs ?? [{ map, popfile: id }], {
				extendedUpgrades: extended,
				teamSize: wanted.team,
				x1000,
			})
	);
	return {
		extended,
		groups: (await starGroups(id, map, stars)).map((group) => ({
			extended: group.extended,
			x1000: group.x1000,
		})),
		map,
		mission: id,
		teams,
		x1000,
	};
}

/** The star counts a player got a chest for, by mission as it is called now. */
async function paidStars(steamId: string): Promise<Map<string, Set<number>>> {
	const rows = await NovusStarRewardModel.find(
		{ mission: { $ne: "" }, steamId },
		{ _id: 0, map: 1, mission: 1, star: 1 }
	)
		.limit(MAX_PAIRS)
		.lean<{ map: string; mission: string; star: number }[]>();
	const out = new Map<string, Set<number>>();
	for (const { map, mission, star } of rows) {
		const id = missionId({ map, popfile: mission });
		out.set(id, (out.get(id) ?? new Set()).add(star));
	}
	return out;
}

/**
 * A player's best stars of each mission, of their ranked runs, and the chests
 * they got: a run in which they played too few waves has stars but pays none.
 */
export const myMissionStars = (steamId: string): Promise<MyMissionStars> =>
	cached(`mission-stars:mine:${steamId}`, CACHE_MS, async () => {
		const [rows, paid] = await Promise.all([
			NovusMissionCompletionModel.aggregate<Row<{ stars: number }>>([
				{
					$match: {
						...RANKED,
						...NOT_AFK,
						map: { $gt: "" },
						stars: { $type: "number" },
						steamId,
					},
				},
				{ $group: { _id: PAIR, stars: { $max: "$stars" } } },
				{ $limit: MAX_PAIRS },
			]),
			paidStars(steamId),
		]);
		const out = new Map<string, MissionBestStars>();
		for (const { _id, stars } of rows) {
			const id = missionId(_id);
			const { best } = missionTimeGroup(_id.x1000, _id.extended);
			const mine: MissionBestStars = out.get(id) ?? {};
			mine[best] = Math.max(mine[best] ?? 0, stars);
			out.set(id, mine);
		}
		return {
			items: [...new Set([...out.keys(), ...paid.keys()])]
				.sort((a, b) => a.localeCompare(b))
				.map((id) => ({
					id,
					paid: [...(paid.get(id) ?? [])].sort((a, b) => a - b),
					stars: out.get(id) ?? {},
				})),
		};
	});
