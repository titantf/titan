// What the ConTracker shows as the reward of a player contract. A player
// contract has no GameContractReward rows (turning them in would go through
// the reward kernel, which mints): the view is built from the escrowed
// per-completion reward, in the same shape as the legacy credits display item
// (2301), so titan-contracts prints it like any other credits reward. The
// reward items (#1496) follow it, in the shape of a staff contract's items.
import { type mongoose, PlayerContractModel, StoreItemModel } from "@hype/db";
import type { RewardView } from "@hype/game-contract";

import { rewardLabel } from "../challenges/rules";
import {
	LEGACY_REWARD_IDS,
	resolveRewards,
} from "../game/challenges-contracts/rewards";

type Session = mongoose.ClientSession | undefined;

/** Credits view of `rewardCents` (whole dollars, as the display item counts them). */
export async function creditsRewardView(
	rewardCents: number,
	session?: Session
): Promise<RewardView> {
	const item = await StoreItemModel.findOne(
		{ legacyId: LEGACY_REWARD_IDS.credits, type: "Display" },
		{ name: 1, quality: 1 },
		session ? { session } : {}
	).lean();
	const quantity = Math.floor(rewardCents / 100);
	const name = item?.name || "Credits";
	return {
		itemId: item ? String(item._id) : null,
		kind: "credits",
		label: rewardLabel({
			legacyItemId: LEGACY_REWARD_IDS.credits,
			name,
			quality: item?.quality ?? "",
			quantity,
			type: "Display",
		}),
		name,
		quality: item?.quality ?? "",
		quantity,
	};
}

/** Reward views of the player contract behind `contractId` (empty: not one). */
export async function playerRewardViews(
	contractId: mongoose.Types.ObjectId,
	session?: Session
): Promise<RewardView[]> {
	const pc = await PlayerContractModel.findOne(
		{ contractId },
		{ itemRewards: 1, rewardCents: 1 },
		session ? { session } : {}
	).lean();
	if (!pc) {
		return [];
	}
	const items = await resolveRewards(
		Array.from(pc.itemRewards ?? [], (r) => ({
			itemId: r.itemId,
			quantity: r.quantity,
		})),
		session
	);
	return [
		...(pc.rewardCents > 0
			? [await creditsRewardView(pc.rewardCents, session)]
			: []),
		...items.map((r) => r.view),
	];
}
