// The battle pass reward an accept makes for its item
// (../../inventory/staff-items/workshop-place): it leaves the pass when the
// item is taken out again (./undo), and the shop step (./steps) puts it on the
// pass once the files are out, or after another accept. The row keeps its
// level meanwhile; a level that a player reached by then is not used again
// (#5054). A pass that is over stays as it was.
import {
	destinationKindOf,
	destinationRefOf,
} from "@hype/contracts/workshop-destinations";
import {
	BattlepassRewardModel,
	CampaignModel,
	type mongoose,
	WorkshopPlacementModel,
	type WorkshopPublishRow,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction } from "../../admin/logs";
import type { ItemActor } from "../../inventory/staff-items/audit";
import { assertNoGemPrices } from "../../inventory/staff-items/gem-reward-guard";
import { endOfPass, reachedLevel } from "../../progression/pass-levels";
import type { PublishRun } from "./steps";

type ActorOf = () => Promise<ItemActor>;

/** The pass the accept put the item on; null when it went somewhere else. */
async function ownPass({
	submissionId,
}: WorkshopPublishRow): Promise<string | null> {
	const placed = await WorkshopPlacementModel.findOne(
		{ placedAt: { $ne: null }, submissionId },
		{ destination: 1 }
	).lean<{ destination: string }>();
	return placed && destinationKindOf(placed.destination) === "battlepass"
		? destinationRefOf(placed.destination)
		: null;
}

/** The pass's name while players can still reach its levels, or null. */
async function openPassName(campaignId: unknown): Promise<string | null> {
	const pass = await CampaignModel.findOne(
		{
			$or: [{ endsAt: null }, { endsAt: { $gt: new Date() } }],
			_id: campaignId,
		},
		{ name: 1 }
	).lean<{ name: string }>();
	return pass?.name ?? null;
}

/** The removal: players who reach its level do not get the item any more. */
export async function takeOwnReward(
	run: PublishRun,
	actorOf: ActorOf,
	reason: string
): Promise<void> {
	const { itemId } = run.row;
	const campaignId = await ownPass(run.row);
	const name = campaignId ? await openPassName(campaignId) : null;
	if (name === null) {
		return;
	}
	const reward = await BattlepassRewardModel.findOne(
		{ campaignId, itemId },
		{ campaignId: 1, level: 1 }
	)
		.sort({ _id: 1 })
		.lean();
	if (!reward) {
		return;
	}
	const actor = await actorOf();
	await run.save({
		endedReward: { campaignId: reward.campaignId, level: reward.level },
	});
	await withTransaction(async (session) => {
		await BattlepassRewardModel.deleteOne({ _id: reward._id }, { session });
		await logStaffAction(
			actor,
			`took item ${String(itemId)} off level ${reward.level} of the battle pass "${name}"; reason: ${reason}`,
			{ session }
		);
	});
}

/**
 * The level it had, or the end of the pass when another reward is there now or
 * a player reached it: rewards are given at a level-up only, so that player
 * would never get the item (#5054).
 */
async function freeLevel(
	campaignId: mongoose.Types.ObjectId,
	level: number,
	session: mongoose.ClientSession
): Promise<number> {
	const taken = await BattlepassRewardModel.exists({
		campaignId,
		level,
	}).session(session);
	if (!taken && (await reachedLevel(campaignId, session)) < level) {
		return level;
	}
	return await endOfPass(campaignId, session);
}

/** Back on the pass, unless staff put it there themselves. */
export async function returnOwnReward(
	run: PublishRun,
	actorOf: ActorOf
): Promise<void> {
	const { endedReward, itemId } = run.row;
	if (!endedReward) {
		return;
	}
	const { campaignId } = endedReward;
	const name = await openPassName(campaignId);
	if (name !== null) {
		const actor = await actorOf();
		await withTransaction(async (session) => {
			const there = await BattlepassRewardModel.exists({
				campaignId,
				itemId,
			}).session(session);
			if (there) {
				return;
			}
			await assertNoGemPrices([String(itemId)], session);
			const level = await freeLevel(campaignId, endedReward.level, session);
			await BattlepassRewardModel.create(
				[{ campaignId, itemId, level, returned: true }],
				{ session }
			);
			await logStaffAction(
				actor,
				`put item ${String(itemId)} on level ${level} of the battle pass "${name}"; reason: it is published in the Workshop`,
				{ session }
			);
		});
	}
	await run.save({ endedReward: null });
}
