// The versions MvM runs were played on (#1845), for the boards: what a row says
// about them, and which ones a mission has runs of. The recorder writes them,
// services/game/presentation-gamemodes/mvm-versions.ts.
import { isBalanceList } from "@hype/contracts/balance/lists";
import {
	type MissionListVersion,
	type MissionPlayedOn,
	type MissionVersionChoice,
	UNKNOWN_VERSION,
	versionKey,
} from "@hype/contracts/mission-times";
import { BalanceVersionModel, NovusMissionCompletionModel } from "@hype/db";

/** A row's fields about its versions. */
export interface VersionRow {
	listVersions?: unknown;
	missionHash?: unknown;
	mods?: unknown;
	serverVersion?: unknown;
}

/** The same fields, of the first row of a `$group`. */
export const FIRST_VERSIONS = {
	listVersions: { $first: "$listVersions" },
	missionHash: { $first: "$missionHash" },
	mods: { $first: "$mods" },
	serverVersion: { $first: "$serverVersion" },
} as const;

const texts = (value: unknown): string[] =>
	Array.isArray(value)
		? value.filter((entry): entry is string => typeof entry === "string")
		: [];

const VERSION = /^\d{1,10}$/;

/** "x1000:2" in its parts; nothing for a list nobody knows. */
export function parseVersion(key: string): MissionListVersion | undefined {
	const at = key.lastIndexOf(":");
	const list = key.slice(0, Math.max(at, 0));
	const version = key.slice(at + 1);
	return isBalanceList(list) && VERSION.test(version)
		? { list, version: Number(version) }
		: undefined;
}

/** What a run was played on, from a row of it. */
export function playedOn(row: VersionRow): MissionPlayedOn {
	const mods = texts(row.mods);
	return {
		...(mods.length > 0 ? { mods } : {}),
		...(Array.isArray(row.listVersions)
			? {
					versions: {
						lists: texts(row.listVersions).flatMap(
							(key) => parseVersion(key) ?? []
						),
						...(typeof row.missionHash === "string"
							? { mission: row.missionHash }
							: {}),
						...(typeof row.serverVersion === "string"
							? { server: row.serverVersion }
							: {}),
					},
				}
			: {}),
	};
}

/** The rows of a version; every row without one. */
export function rowsOnVersion(version: string | null) {
	if (version === null) {
		return {};
	}
	return {
		listVersions: version === UNKNOWN_VERSION ? { $exists: false } : version,
	};
}

/** When each version was saved. The config file, version 0, has no such date. */
async function savedAt(
	versions: readonly MissionListVersion[]
): Promise<Map<string, Date>> {
	const saved = versions.filter(({ version }) => version > 0);
	if (saved.length === 0) {
		return new Map();
	}
	const rows = await BalanceVersionModel.find(
		{ $or: saved.map(({ list, version }) => ({ list, number: version })) },
		{ _id: 0, createdAt: 1, list: 1, number: 1 }
	).lean<{ createdAt: Date; list: string; number: number }[]>();
	return new Map(
		rows.map(({ createdAt, list, number }) => [`${list}:${number}`, createdAt])
	);
}

/** The runs a count is of: null for any team size, or for all time. */
interface Counted {
	span: { $gte: Date; $lt: Date } | null;
	team: number | null;
}

/**
 * The versions the runs of these rows were played on, newest first. `runs` are
 * the ones of the team size and the time that are shown: a version without any
 * stays in the list with 0, so that it can still be picked.
 */
export async function versionsOf(
	match: Record<string, unknown>,
	{ span, team }: Counted
): Promise<{
	unknownVersions: number;
	versions: MissionVersionChoice[];
}> {
	const rows = await NovusMissionCompletionModel.aggregate<{
		_id: string;
		first: Date;
		runs: number;
	}>([
		{ $match: match },
		// One row per player of a run: the run first.
		{
			$group: {
				_id: "$sessionId",
				at: { $min: "$completedAt" },
				team: { $first: "$teamSize" },
				versions: {
					$first: { $ifNull: ["$listVersions", [UNKNOWN_VERSION]] },
				},
			},
		},
		{ $unwind: "$versions" },
		{
			$group: {
				_id: "$versions",
				first: { $min: "$at" },
				runs: {
					$sum: {
						$cond: [
							{
								$and: [
									...(team === null ? [] : [{ $eq: ["$team", team] }]),
									...(span
										? [{ $gte: ["$at", span.$gte] }, { $lt: ["$at", span.$lt] }]
										: []),
								],
							},
							1,
							0,
						],
					},
				},
			},
		},
	]);
	const known = rows.flatMap(({ _id, first, runs }) => {
		const parsed = parseVersion(_id);
		return parsed ? [{ ...parsed, first, runs }] : [];
	});
	const dates = await savedAt(known);
	return {
		unknownVersions: rows.find(({ _id }) => _id === UNKNOWN_VERSION)?.runs ?? 0,
		versions: known
			.map(({ first, list, runs, version }) => ({
				list,
				runs,
				startedAt: (
					dates.get(versionKey({ list, version })) ?? first
				).toISOString(),
				version,
			}))
			.sort((a, b) => a.list.localeCompare(b.list) || b.version - a.version),
	};
}
