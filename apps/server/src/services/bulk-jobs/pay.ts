// Play XP of a bulk job and its end. XP is paid as the page did it before
// (#989): once per PAY_EVERY opened chests and once for the rest at the end,
// through the same grant and under the same daily cap. The transaction that
// pays also takes the chests off `unpaid`, so they are never paid twice.
// XP that can not be paid must not keep a job from ending: a player has one
// running job of a kind, so one that never ends blocks every later press.
import type { ArcadePlayReward } from "@hype/contracts/arcade-play";
import { BULK_JOB_KEEP_MS, BulkJobDropModel, mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { grantArcadePlay } from "../arcade/play-reward";
import { autoEnd, tellOpened } from "./auto";
import { LostClaim, loadHeld, released, saveStep } from "./claims";
import { stored } from "./drops";
import type { BulkJobRow, Session } from "./types";

/** Chests one payment covers, as many as one opening request had. */
export const PAY_EVERY = 100;
/** Failed tries in a row, skips included, after which the job gives up. */
export const GIVE_UP_AFTER = 12;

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

type EndStatus = "done" | "stopped";

async function endJob(
	claim: BulkJobRow,
	status: EndStatus,
	withPay: boolean
): Promise<void> {
	await withTransaction(async (session) => {
		const job = await loadHeld(claim, session);
		const play = withPay ? await paid(job, job.unpaid, session) : job.play;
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
					// What was not paid stays on the row, for whoever looks into it.
					unpaid: withPay ? 0 : job.unpaid,
				},
			},
			session
		);
		// A result that took later chests ends days after its first rows were
		// written: they stay as long as the job, or it would list too few.
		await BulkJobDropModel.updateMany(
			{ jobId: job._id },
			{ $set: { expiresAt } },
			{ session }
		);
		await tellOpened(job, session);
	});
}

/**
 * Ends the job and pays what is left. `stopping` stays as it is: it tells a
 * job the player stopped from one that found nothing more to work on. After
 * GIVE_UP_AFTER failed tries it ends without the payment.
 */
export async function finishJob(
	claim: BulkJobRow,
	status: EndStatus
): Promise<void> {
	try {
		await endJob(claim, status, true);
	} catch (error) {
		if (error instanceof LostClaim) {
			throw error;
		}
		const { tries, unpaid } = await loadHeld(claim);
		if (tries < GIVE_UP_AFTER) {
			throw error;
		}
		await endJob(claim, status, false);
		logEvent(
			"error",
			{ action: "bulk_jobs.xp_not_paid", jobId: String(claim._id), unpaid },
			error
		);
	}
}
