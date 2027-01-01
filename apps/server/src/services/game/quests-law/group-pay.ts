// Pays the members of a full group contract (titantf/titan#196), each in a
// transaction of their own: claim the player's part, take the one payout of
// this quest, day and player, grant the reward. A second pass, another server
// or another API replica finds the part or the payout taken and grants nothing.
//
// Paid is who added at least the run's minimum part, also after they left the
// server, the team or the party. Banned and deleted accounts get nothing.
import {
	GameGroupQuestPartModel,
	GameGroupQuestPayoutModel,
	GameGroupQuestRunModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { QuestReward } from "@hype/game-contract";

import { addGuildXp } from "../../guilds/xp";
import { skipsOf } from "../../progression/seasons/rewards";
import { logGameError } from "../core/log";
import { queuePlayerPush } from "../core/player-push";
import type { Reward } from "../core/rewards";
import { siteCtxIn } from "../core/site-ctx";
import type { ClientSession, ObjectId } from "../core/types";
import { battlepassStatus } from "./battlepass";
import { GROUP_GRACE_MS, readRunKey } from "./group-defs";
import { questReward } from "./quest-rows";

const MILLI_XP = 1000;
const PAY_BATCH = 100;
/**
 * Points of an event that began before the run was full may still arrive
 * (GROUP_GRACE_MS), so a part under the minimum waits this long.
 */
const SETTLE_AFTER_MS = 2 * GROUP_GRACE_MS;

type Outcome = "already" | "banned" | "below" | "deleted" | "paid";

interface Run {
	_id: ObjectId;
	completedAt?: Date | null;
	description: string;
	key: string;
	minPart: number;
	pay?: QuestReward | null;
	questId: ObjectId;
	reward: number;
}

interface Part {
	_id: ObjectId;
	points: number;
	steamId: string;
	userId: ObjectId;
}

const rewardList = ({ battlepassXp, gems, xp }: QuestReward): Reward[] => {
	const out: Reward[] = [];
	if (xp > 0) {
		out.push({
			baseMilliXp: xp * MILLI_XP,
			kind: "xp",
			reason: "questCompleted",
		});
	}
	if (battlepassXp > 0) {
		out.push({ amount: battlepassXp, kind: "battlepassXp" });
	}
	if (gems > 0) {
		out.push({ amount: gems, kind: "gems" });
	}
	return out;
};

/**
 * Grants the reward unless this quest already paid the player that day: the
 * day of the run, however late its last points were added up (#2967).
 */
async function grant(
	run: Run,
	{ steamId, userId }: Part,
	now: Date,
	session: ClientSession
): Promise<Outcome> {
	const { day, scope } = readRunKey(run.key);
	const ctx = await siteCtxIn(
		{
			ledgerRef: { id: run._id, type: "GameGroupQuestRun" },
			now,
			type: "site.groupquests.complete",
			userId,
		},
		session
	);
	if (!ctx) {
		return "deleted";
	}
	const { upsertedCount } = await GameGroupQuestPayoutModel.updateOne(
		{ day, questId: run.questId, steamId },
		{ $setOnInsert: { paidAt: now, runKey: run.key } },
		{ session, upsert: true }
	);
	if (upsertedCount === 0) {
		return "already";
	}
	const reward = questReward(
		{ pay: run.pay ?? null, plusOnly: false, reward: run.reward },
		await battlepassStatus(userId, now, session)
	);
	const summary = await ctx.rewards.grant(userId, rewardList(reward), {
		reason: "groupquests.completed",
	});
	await addGuildXp(
		{
			at: run.completedAt ?? now,
			id: `${String(run._id)}:${String(userId)}`,
			source: "group",
			userId,
		},
		session
	);
	await queuePlayerPush(
		{
			hot: [],
			notice: {
				data: {
					battlepassXp: reward.battlepassXp,
					// The UTC day it pays: the game marks only today's as paid (#6497).
					day,
					description: run.description,
					gems: reward.gems,
					questId: String(run.questId),
					scope,
					xp: summary.xp,
				},
				kind: "groupquests.completed",
			},
			steamId,
		},
		session,
		now
	);
	return "paid";
}

async function settlePart(
	run: Run,
	part: Part,
	skip: "banned" | "deleted" | null,
	now: Date
): Promise<void> {
	await withTransaction(async (session) => {
		const mine = await GameGroupQuestPartModel.findOneAndUpdate(
			{ _id: part._id, settledAt: null },
			{ $set: { settledAt: now } },
			{ projection: { points: 1 }, returnDocument: "after", session }
		).lean();
		if (!mine) {
			return;
		}
		const small = mine.points < run.minPart ? "below" : null;
		const outcome = small ?? skip ?? (await grant(run, part, now, session));
		await GameGroupQuestPartModel.updateOne(
			{ _id: part._id },
			{ $set: { outcome } },
			{ session }
		);
	});
}

/**
 * Settles every member of a full run that is not settled yet. Returns how many
 * could not be paid: the run stays open for them (#6138).
 */
export async function payRun(key: string, now = new Date()): Promise<number> {
	const run = await GameGroupQuestRunModel.findOne({
		key,
		settledAt: null,
		status: "complete",
	}).lean<Run | null>();
	if (!run) {
		return 0;
	}
	const old =
		now.getTime() - (run.completedAt ?? now).getTime() >= SETTLE_AFTER_MS;
	// Until then only who has the minimum is settled.
	const enough = old ? {} : { points: { $gte: run.minPart } };
	let after: ObjectId | null = null;
	let failed = 0;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: one page of members after the other
		const parts: Part[] = await GameGroupQuestPartModel.find(
			{
				runKey: key,
				settledAt: null,
				...enough,
				...(after && { _id: { $gt: after } }),
			},
			{ points: 1, steamId: 1, userId: 1 }
		)
			.sort({ _id: 1 })
			.limit(PAY_BATCH)
			.lean<Part[]>();
		const last = parts.at(-1);
		if (!last) {
			break;
		}
		after = last._id;
		const skips = await skipsOf(
			parts.map(({ steamId, userId }) => ({ rank: 0, steamId, userId })),
			now
		);
		for (const part of parts) {
			const skip = skips.get(String(part.userId));
			try {
				// Left out of the seasons only: contracts still pay.
				// biome-ignore lint/performance/noAwaitInLoops: one payout after another
				await settlePart(
					run,
					part,
					skip === "excluded" ? null : (skip ?? null),
					now
				);
			} catch (error) {
				failed += 1;
				logGameError("[game] group contract payout failed", error);
			}
		}
	}
	if (old && failed === 0) {
		await GameGroupQuestRunModel.updateOne(
			{ key, settledAt: null },
			{ $set: { settledAt: now } }
		);
	}
	return failed;
}
