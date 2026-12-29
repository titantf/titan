// The best MvM times of one player (#1443), for their profile: one for each
// mission and group, from the ranked runs only (./mission-records). Their runs
// that do not count (#1831) are apart, for the page to show on request.
import {
	missionTimeGroup,
	type PlayerInvalidRun,
	type PlayerMissionTime,
	type PlayerMissionTimes,
} from "@hype/contracts/mission-times";
import { type mongoose, NovusMissionCompletionModel } from "@hype/db";

import { NOT_AFK } from "../game/presentation-gamemodes/mvm-times";
import { PLAYED } from "./mission-played";
import {
	INVALID,
	missionId,
	missionRecords,
	RANKED,
	type SavedAs,
} from "./mission-records";
import { invalidOf } from "./mission-times";
import { FIRST_VERSIONS, playedOn, type VersionRow } from "./mission-versions";
import { boardPlaces, playerRuns } from "./player-runs";

/** Times on a profile. */
export const PLAYER_MISSION_TIMES = 12;

/** Somebody without a finished run. */
const NO_RUNS: PlayerMissionTimes["runs"] = {
	bestRank: null,
	missions: 0,
	records: 0,
	runs: 0,
	stars: 0,
};

interface BestRow extends VersionRow {
	_id: SavedAs & { extended: boolean; x1000: boolean };
	completedAt: Date;
	exact?: boolean | null;
	run: mongoose.Types.ObjectId;
	seconds: number;
	stars: unknown;
	teamSize: unknown;
}

interface InvalidRow extends SavedAs, VersionRow {
	completedAt: Date;
	exact?: boolean;
	extendedUpgrades?: boolean;
	invalid: string;
	invalidWave?: number;
	sessionId: mongoose.Types.ObjectId;
	teamSize?: number;
	time: number;
	x1000: boolean;
}

/** The player's newest runs that do not count. */
async function invalidRuns(
	steamId: string,
	records: Awaited<ReturnType<typeof missionRecords>>
): Promise<PlayerInvalidRun[]> {
	const rows = await NovusMissionCompletionModel.find(
		{ ...INVALID, ...PLAYED, map: { $gt: "" }, steamId },
		{
			_id: 0,
			completedAt: 1,
			exact: 1,
			extendedUpgrades: 1,
			invalid: 1,
			invalidWave: 1,
			listVersions: 1,
			map: 1,
			missionHash: 1,
			mods: 1,
			popfile: 1,
			serverVersion: 1,
			sessionId: 1,
			teamSize: 1,
			time: 1,
			x1000: 1,
		}
	)
		.sort({ completedAt: -1, _id: -1 })
		.limit(PLAYER_MISSION_TIMES)
		.lean<InvalidRow[]>();
	return rows.flatMap((row) => {
		const mission = records.get(missionId(row));
		const { invalid } = invalidOf(row);
		if (!(mission && invalid)) {
			return [];
		}
		return [
			{
				completedAt: row.completedAt.toISOString(),
				...(row.exact ? { exact: true as const } : {}),
				extended: row.extendedUpgrades === true,
				id: mission.id,
				invalid,
				map: mission.map,
				name: mission.name,
				...playedOn(row),
				runId: String(row.sessionId),
				seconds: row.time,
				...(typeof row.teamSize === "number" ? { teamSize: row.teamSize } : {}),
				x1000: row.x1000,
			},
		];
	});
}

/** The player's times: records first, then the newest. */
export async function playerMissionTimes(
	steamId: string
): Promise<PlayerMissionTimes> {
	// Most players never finished a mission: one look instead of four reads.
	if (!(await NovusMissionCompletionModel.exists({ steamId }))) {
		return { invalid: [], items: [], runs: NO_RUNS, total: 0 };
	}
	const [rows, records, places] = await Promise.all([
		NovusMissionCompletionModel.aggregate<BestRow>([
			{ $match: { ...RANKED, ...NOT_AFK, map: { $gt: "" }, steamId } },
			{ $sort: { time: 1, completedAt: 1, _id: 1 } },
			{
				$group: {
					_id: {
						extended: { $eq: ["$extendedUpgrades", true] },
						map: "$map",
						popfile: "$popfile",
						x1000: "$x1000",
					},
					...FIRST_VERSIONS,
					completedAt: { $first: "$completedAt" },
					exact: { $first: "$exact" },
					run: { $first: "$sessionId" },
					seconds: { $first: "$time" },
					stars: { $first: "$stars" },
					teamSize: { $first: "$teamSize" },
				},
			},
		]),
		missionRecords(),
		boardPlaces(),
	]);
	const best = new Map<string, PlayerMissionTime>();
	// A mission saved under two names is one mission.
	for (const row of rows.toSorted(
		(a, b) =>
			a.seconds - b.seconds || a.completedAt.getTime() - b.completedAt.getTime()
	)) {
		const { _id, completedAt, exact, run, seconds, stars, teamSize } = row;
		const mission = records.get(missionId(_id));
		const { extended, x1000 } = _id;
		const group = missionTimeGroup(x1000, extended);
		const key = `${mission?.id}:${group.best}`;
		if (!mission || best.has(key)) {
			continue;
		}
		best.set(key, {
			completedAt: completedAt.toISOString(),
			...(exact ? { exact: true as const } : {}),
			extended,
			id: mission.id,
			map: mission.map,
			name: mission.name,
			...playedOn(row),
			// Of two equal times the earlier run is the record, as on the board. A
			// run of the last minute may have no place yet.
			record:
				seconds <= (mission[group.best] ?? seconds) &&
				(places.get(String(run)) ?? 1) === 1,
			seconds,
			...(typeof stars === "number" ? { stars } : {}),
			...(typeof teamSize === "number" ? { teamSize } : {}),
			x1000,
		});
	}
	const items = [...best.values()].sort(
		(a, b) =>
			Number(b.record) - Number(a.record) ||
			b.completedAt.localeCompare(a.completedAt)
	);
	const [invalid, { summary }] = await Promise.all([
		invalidRuns(steamId, records),
		playerRuns(steamId),
	]);
	return {
		invalid,
		items: items.slice(0, PLAYER_MISSION_TIMES),
		runs: summary,
		total: items.length,
	};
}
