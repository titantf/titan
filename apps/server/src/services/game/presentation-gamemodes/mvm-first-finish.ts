// The feed says that a player finished a mission for the first time (#1739).
// When staff take that run off the records the post goes too, and it comes when
// a run counts after all. Whoever has another run of the mission that counts
// keeps their post, or had it for that one.
import { type mongoose, NovusMissionCompletionModel } from "@hype/db";

import { loadProfileCards } from "../../core/user-cards";
import { shareMissionDone } from "../../social/moment-events-more";
import { withdrawThing } from "../../social/moment-events-site";
import { missionNamed } from "../../stats/mission-records";
import { NOT_AFK, sameMission } from "./mvm-times";

type Id = mongoose.Types.ObjectId;

interface Finish {
	map: string;
	popfile?: string;
	steamId: string;
}

/** The players of a run who have no other run of its mission that counts. */
async function onlyFinish(
	sessionId: Id,
	counts: boolean,
	session: mongoose.ClientSession
): Promise<{ map: string; popfile: string; steamIds: string[] } | null> {
	const rows = await NovusMissionCompletionModel.find(
		{
			...NOT_AFK,
			sessionId,
			// The run of a dev server has no bonus, and never had a post.
			...(counts ? { bonusXp: { $gte: 0 }, unranked: "" } : {}),
		},
		{ _id: 0, map: 1, popfile: 1, steamId: 1 },
		{ session }
	).lean<Finish[]>();
	const [first] = rows;
	if (!first) {
		return null;
	}
	const { map, popfile = "" } = first;
	const steamIds = [...new Set(rows.map(({ steamId }) => steamId))];
	const others = await NovusMissionCompletionModel.distinct("steamId", {
		// A row from before the rules counts as finished too.
		...NOT_AFK,
		$or: [{ unranked: "" }, { unranked: { $exists: false } }],
		...sameMission({ map, popfile }),
		sessionId: { $ne: sessionId },
		steamId: { $in: steamIds },
	}).session(session);
	const done = new Set(others.map(String));
	return {
		map,
		popfile,
		steamIds: steamIds.filter((steamId) => !done.has(steamId)),
	};
}

/** Call it after the rows of the run have their new mark, or lost it. */
export async function updateFirstFinish(
	sessionId: Id,
	counts: boolean,
	session: mongoose.ClientSession
): Promise<void> {
	const run = await onlyFinish(sessionId, counts, session);
	if (!run || run.steamIds.length === 0) {
		return;
	}
	const mission = await missionNamed(run);
	const cards = await loadProfileCards(run.steamIds, {
		by: "steamId",
		session,
	});
	for (const { userId } of cards.values()) {
		// biome-ignore lint/performance/noAwaitInLoops: a transaction runs one operation at a time
		await (counts
			? shareMissionDone(userId, { ...mission, map: run.map }, { session })
			: withdrawThing("mission_done", userId, mission.id, session));
	}
}
