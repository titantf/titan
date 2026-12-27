// Play XP of a bulk job and its end. XP is paid as the page did it before
// (#989): once per PAY_EVERY opened chests and once for the rest at the end,
// through the same grant and under the same daily cap. The transaction that
// pays also takes the chests off `unpaid`, so they are never paid twice.
import type { ArcadePlayReward } from "@hype/contracts/arcade-play";
import { BULK_JOB_KEEP_MS, mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { grantArcadePlay } from "../arcade/play-reward";
import { autoEnd, tellOpened } from "./auto";
import { loadHeld, released, saveStep } from "./claims";
import { stored } from "./drops";
import type { BulkJobRow, Session } from "./types";

/** Chests one payment covers, as many as one opening request had. */
export const PAY_EVERY = 100;

/** Two payments as one: amounts added up, the cap as the last one left it. */
export function addPlay(
	sum: ArcadePlayReward | null,
	next: ArcadePlayReward | null
): ArcadePlayReward | null {
	if (!(sum && next)) {
		return next ?? sum;
	}
	return {
		...next,
		battlepassXp: sum.battlepassXp + next.battlepassXp,
		dailyGems: sum.dailyGems + next.dailyGems,
		levelUps: [...sum.levelUps, ...next.levelUps],
		xp: sum.xp + next.xp,
	};
}

/** Pays `units` opened chests and answers the job's `play` after it. */
async function paid(
	job: BulkJobRow,
	units: number,
	session: Session
): Promise<ArcadePlayReward | null> {
	if (units < 1) {
		return job.play;
	}
	const reward = await grantArcadePlay(
		job.userId,
		{
			action: "open",
			game: "chests",
			ref: { id: new mongoose.Types.ObjectId(), type: "ChestOpen" },
			units,
		},
		{ now: new Date(), session }
	);
	return stored(addPlay(job.play, reward));
}

/** Pays the next PAY_EVERY chests, when that many are waiting. */
export async function payDue(claim: BulkJobRow): Promise<void> {
	await withTransaction(async (session) => {
		const job = await loadHeld(claim, session);
		if (job.unpaid < PAY_EVERY) {
			return;
		}
		const play = await paid(job, PAY_EVERY, session);
		await saveStep(
			claim,
			// Trouble with a payment never counts against the chests after it.
			{ $inc: { unpaid: -PAY_EVERY }, $set: { play, tries: 0 } },
			session
		);
	});
}

/**
 * Ends the job and pays what is left. `stopping` stays as it is: it tells a
 * job the player stopped from one that found nothing more to work on.
 */
export async function finishJob(
	claim: BulkJobRow,
	status: "done" | "stopped"
): Promise<void> {
	await withTransaction(async (session) => {
		const job = await loadHeld(claim, session);
		const play = await paid(job, job.unpaid, session);
		const finishedAt = new Date();
		const expiresAt = new Date(finishedAt.getTime() + BULK_JOB_KEEP_MS);
		await saveStep(
			claim,
			{
				$set: {
					...released(),
					...autoEnd(job),
					expiresAt,
					finishedAt,
					play,
					status,
					tries: 0,
					unpaid: 0,
				},
			},
			session
		);
		await tellOpened(job, session);
	});
}
