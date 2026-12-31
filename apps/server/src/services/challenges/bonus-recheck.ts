// The bonus of a campaign contract that staff made shorter (titantf/titan#5271).
// It is paid when a step is finished and the count is exactly right, so a player
// who had already done enough never got it. The edit leaves a mark on the pack
// (./factory-edit.ts), and this pays the players it is about, once each.
import {
	ChallengeModel,
	ChallengeSetModel,
	ChallengeUserStateModel,
	type mongoose,
	UserChallengeModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { STEP_IN_PLAY } from "../game/challenges-contracts/game-fit";
import { paySetBonus } from "../game/challenges-contracts/set-bonus";
import { siteCtxIn } from "../game/core/site-ctx";
import { bonusNeed } from "./rules";

type Id = mongoose.Types.ObjectId;

/**
 * Every bonus paid since 24 December 2026 is on the player's challenge state
 * (#1773). Who had done enough before that may have been paid without it.
 */
const PAID_BONUS_KNOWN_SINCE = new Date("2026-12-24T12:00:00Z");

const PACK_FIELDS = {
	bonusRecheck: 1,
	name: 1,
	plusMonths: 1,
	rewardRequirement: 1,
	rewardsFrom: 1,
	updatedAt: 1,
} as const;

interface Pack {
	_id: Id;
	bonusRecheck: { at: Date; need: number };
	name: string;
	plusMonths?: number | null;
	rewardRequirement: number;
	rewardsFrom?: Id | null;
	updatedAt?: Date | null;
}

export interface BonusRecheckReport {
	/** Players whose payment went wrong: the next run tries again. */
	failed: number;
	packs: number;
	paid: number;
	/** Left out: they may have been paid before payments were recorded. */
	unsure: number;
}

/** The pack as it was read: a later edit starts over with the next run. */
const sameEdit = (pack: Pack) => ({
	_id: pack._id,
	"bonusRecheck.at": pack.bonusRecheck.at,
	updatedAt: pack.updatedAt ?? null,
});

/** Who has done enough now, and had not under the rule before the edit. */
async function playersOwed(
	pack: Pack
): Promise<{ owed: Id[]; unsure: number }> {
	const steps = await ChallengeModel.find(
		{ setId: pack._id, ...STEP_IN_PLAY },
		{ _id: 1 }
	).lean();
	const need = bonusNeed(pack.rewardRequirement, steps.length);
	if (need <= 0) {
		return { owed: [], unsure: 0 };
	}
	const { at, need: needBefore } = pack.bonusRecheck;
	const rows = await UserChallengeModel.aggregate<{ _id: Id; early: number }>([
		{
			$match: {
				challengeId: { $in: steps.map((step) => step._id) },
				setId: pack._id,
				status: "completed",
			},
		},
		{
			$group: {
				_id: "$userId",
				// No date sorts before every date: finished long ago.
				atEdit: { $sum: { $cond: [{ $lte: ["$completedAt", at] }, 1, 0] } },
				done: { $sum: 1 },
				early: {
					$sum: {
						$cond: [{ $lte: ["$completedAt", PAID_BONUS_KNOWN_SINCE] }, 1, 0],
					},
				},
			},
		},
		{ $match: { atEdit: { $lt: needBefore }, done: { $gte: need } } },
		{ $sort: { _id: 1 } },
	]);
	const sure = rows.filter((row) => row.early < need);
	return {
		owed: sure.map((row) => row._id),
		unsure: rows.length - sure.length,
	};
}

/** Pays one player; false when there is nothing to pay any more. */
async function payOne(pack: Pack, userId: Id, now: Date): Promise<boolean> {
	return await withTransaction(async (session) => {
		if (!(await ChallengeSetModel.exists(sameEdit(pack)).session(session))) {
			return false;
		}
		// One completion or payment of a player at a time, as when a step is done.
		await ChallengeUserStateModel.updateOne(
			{ userId },
			{ $inc: { version: 1 }, $setOnInsert: { userId } },
			{ session, upsert: true }
		);
		const ctx = await siteCtxIn(
			{
				ledgerRef: { id: pack._id, type: "ChallengeSet" },
				now,
				type: "site.challenges.bonusRecheck",
				userId,
			},
			session
		);
		if (!ctx) {
			return false;
		}
		const fixed = await UserChallengeModel.exists({
			fixedRewards: true,
			setId: pack._id,
			userId,
		}).session(session);
		const bonus = await paySetBonus(
			ctx,
			{ steamId: ctx.steamId, userId },
			{ _id: pack._id, name: pack.name },
			{
				fixed: fixed !== null,
				held: Boolean(pack.rewardsFrom),
				plusMonths: pack.plusMonths ?? 0,
			}
		);
		return bonus !== null;
	});
}

/** Pays what the shortened packs owe and takes their mark off. */
export async function recheckBonuses({
	now = new Date(),
	signal,
}: {
	now?: Date;
	signal?: AbortSignal;
} = {}): Promise<BonusRecheckReport> {
	const report: BonusRecheckReport = {
		failed: 0,
		packs: 0,
		paid: 0,
		unsure: 0,
	};
	const packs = await ChallengeSetModel.find(
		{ "bonusRecheck.at": { $gt: new Date(0) } },
		PACK_FIELDS
	).lean<Pack[]>();
	for (const pack of packs) {
		// biome-ignore lint/performance/noAwaitInLoops: one pack after the other, it is a job in the background
		const { owed, unsure } = await playersOwed(pack);
		let failed = 0;
		for (const userId of owed) {
			signal?.throwIfAborted();
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one small transaction per player
				report.paid += (await payOne(pack, userId, now)) ? 1 : 0;
			} catch (error) {
				failed += 1;
				logEvent(
					"warn",
					{
						action: "challenges.bonusRecheck",
						setId: String(pack._id),
						userId: String(userId),
					},
					error
				);
			}
		}
		report.failed += failed;
		report.packs += 1;
		report.unsure += unsure;
		if (failed === 0) {
			// Not an edit: a form that staff have open stays good.
			await ChallengeSetModel.updateOne(
				sameEdit(pack),
				{ $set: { bonusRecheck: null } },
				{ timestamps: false }
			);
		}
	}
	return report;
}
