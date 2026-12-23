// Legacy reward rows (challenge_reward, challenge_set_reward, job_reward) →
// reward-kernel grants and in-game views. Legacy "Display" items carried the
// currency kinds by magic id (titan/challenge/function.sp, titan/contract/turnin.sp):
// 2301 credits ($), 2302 XP, 2303 gems, 3226 battle-pass XP. Other Display
// items were announced only, never granted.
import { type mongoose, StoreItemModel } from "@hype/db";
import type { RewardView } from "@hype/game-contract";

import { rewardLabel, rewardName } from "../../challenges/rules";
import { GameRejection } from "../core/errors";
import type { EventCtx } from "../core/registry";
import type { Reward } from "../core/rewards";

type Id = mongoose.Types.ObjectId;

export const LEGACY_REWARD_IDS = {
	battlepassXp: 3226,
	credits: 2301,
	gems: 2303,
	xp: 2302,
} as const;

const DISPLAY_KIND = new Map<number, RewardView["kind"]>([
	[LEGACY_REWARD_IDS.credits, "credits"],
	[LEGACY_REWARD_IDS.xp, "xp"],
	[LEGACY_REWARD_IDS.gems, "gems"],
	[LEGACY_REWARD_IDS.battlepassXp, "battlepassXp"],
]);

export interface RewardRow {
	itemId: Id;
	quantity: number;
}

interface ItemLean {
	_id: Id;
	legacyId?: unknown;
	name: string;
	quality?: string | null;
	type?: string | null;
}

/** One reward row resolved against its store item. */
export interface ResolvedReward {
	item: ItemLean;
	quantity: number;
	view: RewardView;
}

/** What the reward label rules read of a store item. */
const labelInput = (item: ItemLean, quantity: number) => ({
	legacyItemId: typeof item.legacyId === "number" ? item.legacyId : null,
	name: item.name,
	quality: item.quality ?? "",
	quantity,
	type: item.type ?? "",
});

function viewOf(item: ItemLean, quantity: number): RewardView {
	const input = labelInput(item, quantity);
	const kind: RewardView["kind"] =
		input.type === "Display"
			? (DISPLAY_KIND.get(input.legacyItemId ?? -1) ?? "display")
			: "item";
	return {
		itemId: String(item._id),
		kind,
		label: rewardLabel(input),
		name: item.name,
		quality: input.quality,
		quantity,
	};
}

/** A reward in the `challenges.completed` notice. */
export interface NoticeReward {
	/** Absent for a reward that is not an item (Titan+ months). */
	itemId?: string;
	label: string;
	/** The label of several without a number, so the plugin can sum rewards. */
	many?: string;
	quality: string;
	quantity?: number;
}

export const noticeReward = ({
	item,
	quantity,
	view,
}: ResolvedReward): NoticeReward => ({
	itemId: view.itemId ?? undefined,
	label: view.label,
	many: rewardName(labelInput(item, 2)),
	quality: view.quality,
	quantity,
});

/** Resolve reward rows (missing store items are skipped), ordered by item name. */
export async function resolveRewards(
	rows: readonly RewardRow[],
	session?: mongoose.ClientSession
): Promise<ResolvedReward[]> {
	if (rows.length === 0) {
		return [];
	}
	const ids = [...new Set(rows.map((r) => String(r.itemId)))];
	const items = await StoreItemModel.find(
		{ _id: { $in: ids } },
		{ legacyId: 1, name: 1, quality: 1, type: 1 },
		session ? { session } : {}
	).lean<ItemLean[]>();
	const byId = new Map(items.map((i) => [String(i._id), i]));
	const out: ResolvedReward[] = [];
	for (const row of rows) {
		const item = byId.get(String(row.itemId));
		if (item) {
			out.push({
				item,
				quantity: row.quantity,
				view: viewOf(item, row.quantity),
			});
		}
	}
	return out.sort(
		(a, b) =>
			a.view.name.localeCompare(b.view.name) ||
			String(a.item._id).localeCompare(String(b.item._id))
	);
}

/** Kernel reward of a resolved row (null: display-only or empty). */
export function toKernelReward(
	r: ResolvedReward,
	xpReason: string
): Reward | null {
	const qty = Math.floor(r.quantity);
	if (qty <= 0) {
		return null;
	}
	switch (r.view.kind) {
		case "credits":
			return { cents: qty * 100, kind: "credits" };
		case "xp":
			return { baseMilliXp: qty * 1000, kind: "xp", reason: xpReason };
		case "gems":
			return { amount: qty, kind: "gems" };
		case "battlepassXp":
			return { amount: qty, kind: "battlepassXp" };
		case "item":
			return { itemRef: String(r.item._id), kind: "item", qty };
		default:
			return null;
	}
}

/**
 * Grant resolved rewards through the kernel. Battle-pass XP is granted on its
 * own first: when no `battlepassXp` handler is registered (quests-law not
 * deployed) the kernel refuses before writing anything, so it is skipped and
 * reported instead of failing the whole completion.
 */
export async function grantResolved(
	ctx: EventCtx,
	userId: Id,
	rewards: readonly ResolvedReward[],
	opts: { reason: string; xpReason: string }
): Promise<{ granted: RewardView[]; skipped: string[] }> {
	const granted: RewardView[] = [];
	const skipped: string[] = [];
	const rest: Reward[] = [];
	for (const r of rewards) {
		const reward = toKernelReward(r, opts.xpReason);
		if (!reward) {
			continue;
		}
		if (reward.kind === "battlepassXp") {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: grants are ordered in one transaction
				await ctx.rewards.grant(userId, [reward], { reason: opts.reason });
				granted.push(r.view);
			} catch (error) {
				if (
					error instanceof GameRejection &&
					error.code === "REWARD_UNSUPPORTED"
				) {
					skipped.push(r.view.label);
					continue;
				}
				throw error;
			}
			continue;
		}
		rest.push(reward);
		granted.push(r.view);
	}
	if (rest.length > 0) {
		await ctx.rewards.grant(userId, rest, { reason: opts.reason });
	}
	if (skipped.length > 0) {
		ctx.audit({ skippedRewards: skipped });
	}
	return { granted, skipped };
}
