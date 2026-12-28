// A finished MvM run as the site shows it (#1893), from the rows the recorder
// saved, one per player. The list: ./mission-runs. One run: ./mission-run.
import {
	MISSION_UNRANKED_REASONS,
	type MissionRunItem,
	type MissionRunMission,
	type MissionRunServer,
	type MissionRunStatus,
	type MissionUnrankedReason,
	missionRunMode,
} from "@hype/contracts/mission-runs";
import type { MissionTimePlayer } from "@hype/contracts/mission-times";
import { type mongoose, NovusMissionCompletionModel } from "@hype/db";
import { type MvmRunReward, mvmRewardLines } from "@hype/game-contract";

import { cached } from "./cache";
import {
	catalogue,
	mapKey,
	missionId,
	missionNamed,
	missionRecords,
	type SavedAs,
} from "./mission-records";
import { type RunRow, toRun } from "./mission-times";

type Id = mongoose.Types.ObjectId;

const MISSIONS_CACHE_MS = 60_000;
/** Mission names read. */
const MAX_NAMES = 5000;

/** A saved row of a run, with what the boards do not need. */
export interface SavedRunRow extends RunRow {
	extendedUpgrades?: unknown;
	map: string;
	popfile?: string;
	rewards?: MvmRunReward[];
	serverId?: Id;
	sessionId: Id;
	unranked?: unknown;
	x1000?: unknown;
}

/** What each player got for the run on top of its rating, in words (#1980). */
export const rewardsOf = (
	rows: readonly SavedRunRow[]
): Map<string, string[]> =>
	new Map(
		rows.flatMap(({ rewards, steamId }) =>
			rewards?.length ? [[steamId, mvmRewardLines(rewards)] as const] : []
		)
	);

/** Rows of a run with a game and a mission: only those have a page. */
export const WITH_PAGE = {
	$expr: { $eq: [{ $type: "$sessionId" }, "objectId"] },
	map: { $gt: "" },
} as const;

/** The rows of these runs, one run after the other in the order asked for. */
export async function runRows(
	sessionIds: readonly Id[]
): Promise<[SavedRunRow, ...SavedRunRow[]][]> {
	const rows = await NovusMissionCompletionModel.find({
		map: WITH_PAGE.map,
		sessionId: { $in: sessionIds },
	}).lean<SavedRunRow[]>();
	const runs = Map.groupBy(rows, (row) => String(row.sessionId));
	return sessionIds.flatMap((id) => {
		const [first, ...rest] = runs.get(String(id)) ?? [];
		return first ? [[first, ...rest] as [SavedRunRow, ...SavedRunRow[]]] : [];
	});
}

const pick = ({
	id,
	map,
	name,
	tier,
}: MissionRunMission): MissionRunMission => ({ id, map, name, tier });

const unlisted = async (saved: SavedAs): Promise<MissionRunMission> => ({
	...(await missionNamed(saved)),
	map: mapKey(saved.map),
	tier: "other",
});

/** A mission with a finished run, as its rows name it. */
export interface RunMission {
	/** One of these runs counts; else all of them are invalid. */
	counts: boolean;
	/** With the map of these runs: some missions are played on more than one. */
	mission: MissionRunMission;
	saved: SavedAs;
	/** Team sizes with one of these runs. */
	teams: number[];
}

/** The key of `runMissions`: a mission has one for each name it is saved by. */
export const savedKey = ({ map, popfile }: { map: string; popfile?: string }) =>
	`${map}/${popfile ?? ""}`;

/** Every mission with a finished run that has a page, ranked or not. */
export const runMissions = (): Promise<Map<string, RunMission>> =>
	cached("mission-runs:missions", MISSIONS_CACHE_MS, async () => {
		const [names, records, listed] = await Promise.all([
			NovusMissionCompletionModel.aggregate<{
				_id: { map: string; popfile?: string };
				counts: boolean;
				teams: unknown[];
			}>([
				{ $match: WITH_PAGE },
				{
					$group: {
						_id: { map: "$map", popfile: "$popfile" },
						counts: { $max: { $eq: [{ $ifNull: ["$invalid", null] }, null] } },
						teams: { $addToSet: "$teamSize" },
					},
				},
				{ $limit: MAX_NAMES },
			]),
			missionRecords(),
			catalogue(),
		]);
		const played = await Promise.all(
			names.map(async ({ _id, counts, teams: sizes }) => {
				const teams = sizes.filter((size) => typeof size === "number");
				const saved = { map: _id.map, popfile: _id.popfile ?? "" };
				const id = missionId(saved);
				const known = records.get(id);
				if (!known) {
					// Only unranked runs, or first played a moment ago.
					return { counts, mission: await unlisted(saved), saved, teams };
				}
				// The servers' lists know the map, whatever version of it was saved.
				const map = listed.has(id) ? known.map : mapKey(saved.map);
				return { counts, mission: { ...pick(known), map }, saved, teams };
			})
		);
		const out = new Map<string, RunMission>();
		for (const { counts, mission, saved, teams } of played) {
			const key = savedKey(saved);
			// Rows without a popfile and with an empty one are two names here.
			const other = out.get(key);
			out.set(key, {
				counts: counts || (other?.counts ?? false),
				mission,
				saved,
				teams: [...new Set([...teams, ...(other?.teams ?? [])])],
			});
		}
		return out;
	});

/** The mission of a run; a new one may not be in the kept list yet. */
export async function missionOfRun(row: {
	map: string;
	popfile?: string;
}): Promise<MissionRunMission> {
	const known = (await runMissions()).get(savedKey(row));
	return (
		known?.mission ?? unlisted({ map: row.map, popfile: row.popfile ?? "" })
	);
}

const isReason = (value: unknown): value is MissionUnrankedReason =>
	typeof value === "string" && value in MISSION_UNRANKED_REASONS;

function statusOf(row: SavedRunRow): MissionRunStatus {
	if (typeof row.invalid === "string") {
		return "invalid";
	}
	if (typeof row.unranked !== "string") {
		return "older";
	}
	return row.unranked === "" ? "ranked" : "unranked";
}

/** A run without the cards of its players. */
export type BareRunItem = Omit<MissionRunItem, "players"> & {
	players: Omit<MissionTimePlayer, "player">[];
};

export function runItem(
	rows: readonly [SavedRunRow, ...SavedRunRow[]],
	mission: MissionRunMission,
	servers: ReadonlyMap<string, MissionRunServer>
): BareRunItem {
	const [first] = rows;
	const { completedAt, seconds, sessionId, stars, ...run } = toRun(
		first.sessionId,
		rows
	);
	const status = statusOf(first);
	const server = servers.get(String(first.serverId));
	return {
		...run,
		// A run that does not count has no stars, whatever was saved.
		...(status !== "invalid" && stars !== undefined ? { stars } : {}),
		...(server ? { server } : {}),
		...(status === "unranked" && isReason(first.unranked)
			? { unranked: first.unranked }
			: {}),
		completedAt: completedAt.toISOString(),
		id: String(sessionId),
		mission,
		mode: missionRunMode(first.x1000 === true, first.extendedUpgrades === true),
		seconds: seconds > 0 ? seconds : null,
		status,
	};
}
