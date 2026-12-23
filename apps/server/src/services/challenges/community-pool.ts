// Weekly community goals defined in code (#360): healing done and critical
// damage. The `community-challenge-pool` job puts each one in the pool once,
// under a fixed id, so what staff change on it later (name, goal, switched
// off) stays. The refresh job (./community.ts) picks from the pool; every
// week pays the same rewards, so a goal has none of its own.
import {
	CommunityChallengeModel,
	GameCommunityLawModel,
	mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { LawFilter } from "@hype/game-contract";

import { getGameVersion } from "../servers/game";

export interface CommunityGoal {
	filter: LawFilter;
	id: string;
	module: string;
	name: string;
	points: number;
	/** The first plugin release that surely counts this goal, by run number. */
	sinceBuild?: number;
}

/**
 * The `crit` filter part shipped with a plugin release soon after 3.2.0.477,
 * and an older plugin counts nothing for it. A release's number is not known
 * when its code is written, so this leaves room.
 */
export const CRIT_SINCE_BUILD = 700;

export const COMMUNITY_GOALS: readonly CommunityGoal[] = [
	{
		filter: { v: 1 },
		id: "360000000000000000000001",
		module: "heal",
		name: "Heal 3M health",
		points: 3_000_000,
	},
	{
		filter: { crit: true, v: 1 },
		id: "360000000000000000000002",
		module: "damage",
		name: "Deal 5M critical damage",
		points: 5_000_000,
		sinceBuild: CRIT_SINCE_BUILD,
	},
];

/** The run number of the published plugin release, 0 when there is none. */
async function publishedRun(): Promise<number> {
	const { build, buildName } = await getGameVersion();
	return buildName.startsWith("plugins-v") ? build : 0;
}

/** Adds the goals the pool never had. `waiting`: the plugins can't count it yet. */
export async function ensureCommunityPool(): Promise<{
	created: string[];
	waiting: string[];
}> {
	const known = await CommunityChallengeModel.find(
		{ _id: { $in: COMMUNITY_GOALS.map((g) => g.id) } },
		{ _id: 1 }
	).lean();
	const have = new Set(known.map((c) => String(c._id)));
	const missing = COMMUNITY_GOALS.filter((g) => !have.has(g.id));
	if (missing.length === 0) {
		return { created: [], waiting: [] };
	}
	const run = await publishedRun();
	const ready = missing.filter((g) => run >= (g.sinceBuild ?? 0));
	if (ready.length > 0) {
		// Goal and law together: a goal without its law would count nothing.
		await withTransaction(async (session) => {
			await CommunityChallengeModel.insertMany(
				ready.map(({ id, name, points }) => ({
					_id: new mongoose.Types.ObjectId(id),
					name,
					points,
				})),
				{ session }
			);
			await GameCommunityLawModel.insertMany(
				ready.map(({ filter, id, module }) => ({
					challengeId: new mongoose.Types.ObjectId(id),
					filter,
					module,
				})),
				{ session }
			);
		});
	}
	return {
		created: ready.map((g) => g.name),
		waiting: missing.filter((g) => !ready.includes(g)).map((g) => g.name),
	};
}
