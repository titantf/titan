// The people on an event page (#1059): who answered Going, and after the
// event the players who finished its linked challenge pack.
import type { EventRecap } from "@hype/contracts/events";
import {
	ChallengeModel,
	ChallengeSetModel,
	EventRegistrationModel,
	UserChallengeModel,
} from "@hype/db";

import { setFinishTarget } from "../challenges/leaderboards";
import { cached } from "../stats/cache";
import { type PublicProfile, profilesFor } from "./access";
import type { ObjectIdT } from "./types";

/** Faces in the event page's "Going" stack. */
export const GOING_SHOWN = 12;
/** Faces in the recap's "Finished the pack" row. */
export const FINISHERS_SHOWN = 12;
/** One count of a pack's finishers serves every visit for this long. */
const FINISHERS_TTL_MS = 60_000;
export const FINISHERS_CACHE_PREFIX = "event-finishers:";

const inOrder = (ids: ObjectIdT[], profiles: Map<string, PublicProfile>) =>
	ids
		.map((id) => profiles.get(String(id)))
		.filter((p): p is PublicProfile => !!p);

/** The newest Going answers of one event (its own date, not the series). */
export async function goingProfiles(
	eventId: ObjectIdT
): Promise<PublicProfile[]> {
	const rows = await EventRegistrationModel.find(
		{ eventId, response: "yes" },
		{ userId: 1 }
	)
		.sort({ respondedAt: -1, _id: -1 })
		.limit(GOING_SHOWN)
		.lean<{ userId: ObjectIdT }[]>();
	const ids = rows.map((r) => r.userId);
	return inOrder(ids, await profilesFor(ids));
}

interface Finishers {
	count: number;
	ids: ObjectIdT[];
}

/** Reads every finished challenge of the pack, so visits share the answer. */
async function countFinishers(setId: ObjectIdT): Promise<Finishers> {
	const [set, total] = await Promise.all([
		ChallengeSetModel.findById(setId, { rewardRequirement: 1 }).lean<{
			rewardRequirement?: number | null;
		}>(),
		ChallengeModel.countDocuments({ setId }),
	]);
	if (!set || total === 0) {
		return { count: 0, ids: [] };
	}
	const target = setFinishTarget(set.rewardRequirement ?? 0, total);
	const [result] = await UserChallengeModel.aggregate<{
		count: { n: number }[];
		rows: { _id: ObjectIdT }[];
	}>([
		{ $match: { setId, status: "completed" } },
		{
			$group: {
				_id: "$userId",
				done: { $sum: 1 },
				finishedAt: { $max: "$completedAt" },
			},
		},
		{ $match: { done: { $gte: target } } },
		{
			$facet: {
				count: [{ $count: "n" }],
				rows: [
					{ $sort: { finishedAt: 1, _id: 1 } },
					{ $limit: FINISHERS_SHOWN },
				],
			},
		},
	]);
	return {
		count: result?.count[0]?.n ?? 0,
		ids: (result?.rows ?? []).map((r) => r._id),
	};
}

/**
 * Players who finished the pack (as many completed challenges as its reward
 * asks for, the same target as the pack's leaderboard), first to finish
 * first, and how many finished in all. Who they are is read on every visit,
 * so a new name or picture shows at once.
 */
export async function packRecap(setId: ObjectIdT): Promise<EventRecap> {
	const { count, ids } = await cached(
		`${FINISHERS_CACHE_PREFIX}${setId}`,
		FINISHERS_TTL_MS,
		() => countFinishers(setId)
	);
	return { finished: count, finishers: inOrder(ids, await profilesFor(ids)) };
}
