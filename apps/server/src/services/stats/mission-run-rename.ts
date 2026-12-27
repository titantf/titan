// MvM runs that were saved under a name that is no mission file (#2944). Some
// community missions write a title over their file name; before 1872765d their
// runs went to a mission of that title, so the mission was listed twice.
//
// Run by scripts/rename-mission-runs.ts. The stars that were paid move in the
// same transaction as the runs, or the job `mvm-records` would pay them again.
import {
	type mongoose,
	NovusMissionCompletionModel,
	NovusRankRewardModel,
	NovusStarRewardModel,
	NovusStarTimesModel,
	NovusWaveModel,
} from "@hype/db";
import { escapeRegex } from "@hype/db/lib/text";
import { withTransaction } from "@hype/db/lib/tx";

import { mapKey, missionId } from "./mission-records";

export interface Rename {
	/** The wrong mission id. */
	from: string;
	/** The map as the runs name it. */
	map: string;
	/** Name of the mission file, without `.pop`. */
	to: string;
}

export interface RenamedRuns {
	/** Rows of finished runs. */
	runs: number;
	/** Rows of paid stars. */
	stars: number;
	/** Rows of star times that were taken out: the job works them out again. */
	starTimes: number;
	/** Rows of waves. */
	waves: number;
}

interface StarRow {
	_id: mongoose.Types.ObjectId;
	star: number;
	steamId: string;
}

const NOTHING: RenamedRuns = { runs: 0, starTimes: 0, stars: 0, waves: 0 };

/** The ways the rows of a map write the wrong name. */
async function wrongNames({ from, map }: Rename): Promise<string[]> {
	const names = await NovusMissionCompletionModel.distinct("popfile", { map });
	return names.filter(
		(popfile): popfile is string =>
			typeof popfile === "string" &&
			popfile !== "" &&
			missionId({ map, popfile }) === from.toLowerCase()
	);
}

/** A star the player has under the right name too stays there, once. */
async function moveStars(
	{ from, map, to }: Rename,
	session: mongoose.ClientSession
): Promise<number> {
	const mission = missionId({ map, popfile: to });
	const fields = { star: 1, steamId: 1 } as const;
	const own = { map: mapKey(map) };
	const wrong = await NovusStarRewardModel.find(
		{ ...own, mission: from.toLowerCase() },
		fields,
		{ session }
	).lean<StarRow[]>();
	const right = await NovusStarRewardModel.find(
		{ ...own, mission, steamId: { $in: wrong.map((row) => row.steamId) } },
		fields,
		{ session }
	).lean<StarRow[]>();
	const has = new Set(right.map(({ star, steamId }) => `${steamId}:${star}`));
	const ids = (twice: boolean) =>
		wrong
			.filter(({ star, steamId }) => has.has(`${steamId}:${star}`) === twice)
			.map((row) => row._id);
	await NovusStarRewardModel.deleteMany(
		{ _id: { $in: ids(true) } },
		{ session }
	);
	await NovusStarRewardModel.updateMany(
		{ _id: { $in: ids(false) } },
		{ $set: { mission } },
		{ session }
	);
	return wrong.length;
}

/**
 * Gives the runs of a wrong name the mission they were played on; with `write`
 * false it only counts. A second run finds nothing.
 */
export async function renameMissionRuns(
	rename: Rename,
	write: boolean
): Promise<RenamedRuns> {
	const { from, map, to } = rename;
	const names = await wrongNames(rename);
	if (names.length === 0) {
		return NOTHING;
	}
	const rows = { map, popfile: { $in: names } };
	// A place of the week is paid per board, and the name is part of the board.
	const placed = await NovusRankRewardModel.exists({
		board: { $regex: `^${escapeRegex(from.toLowerCase())}:` },
	});
	if (placed) {
		throw new Error(`Places of the week were paid for ${from}: move them too.`);
	}
	if (!write) {
		const [runs, stars, starTimes, waves] = await Promise.all([
			NovusMissionCompletionModel.countDocuments(rows),
			NovusStarRewardModel.countDocuments({
				map: mapKey(map),
				mission: from.toLowerCase(),
			}),
			NovusStarTimesModel.countDocuments(rows),
			NovusWaveModel.countDocuments(rows),
		]);
		return { runs, starTimes, stars, waves };
	}
	const change = { $set: { popfile: to } };
	// Before the runs: this can be done again, but not found again without them.
	const waves = await NovusWaveModel.updateMany(rows, change);
	const starTimes = await NovusStarTimesModel.deleteMany(rows);
	const moved = await withTransaction(async (session) => {
		const stars = await moveStars(rename, session);
		const runs = await NovusMissionCompletionModel.updateMany(rows, change, {
			session,
		});
		return { runs: runs.modifiedCount, stars };
	});
	return {
		...moved,
		starTimes: starTimes.deletedCount,
		waves: waves.modifiedCount,
	};
}
