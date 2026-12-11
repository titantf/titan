// Reward items for the Challenge Factory: the legacy picker's item types,
// minus Titanium quality, crafted variants and Chemistry Sets
// (`isNeverDropped`), enforced server-side (legacy accepted any item id).
import { StoreItemModel } from "@hype/db";

import { droppableFilter } from "../inventory/variants";
import { ChallengeError } from "./errors";
import { cleanItemText } from "./rules";

/** Item types offered by the legacy reward picker ("*Name Tag*" = any type containing it). */
export const REWARD_ITEM_TYPES = [
	"Miscellaneous",
	"Display",
	"Consumable",
	"Passive",
	"Battle Call",
	"Death Cry",
	"Medic Cry",
	"Dispenser Theme",
	"REM",
	"Emote",
	"Taunt",
	"Ubercharge Reaction",
	"Trail",
	"Name Dye",
	"Chat Dye",
] as const;
const NAME_TAG = /Name Tag/u;
const MAX_QUANTITY = 1_000_000;

/**
 * Items that turn into money or paid perks when used (gift cards → wallet
 * credit, Titan+ passes, EXP packs). Root only: a mod-authored pack goes live
 * at once on a code the mod picks, so these would mint value.
 */
export const VALUE_ITEM_FUNCTION_RE = /^Item_(?:Gift|EXPPack)/iu;

/** Non-root staff: at most this many of one reward item per pack/challenge. */
export const NON_ROOT_MAX_REWARD_QUANTITY = 5;
/** Non-root staff: packs need a finite number of uses (1..this). */
export const NON_ROOT_MAX_USES = 1000;

export const rewardItemFilter = {
	$or: [{ type: { $in: [...REWARD_ITEM_TYPES] } }, { type: NAME_TAG }],
	...droppableFilter(),
};

/** Reward filter for a staff member (non-root: no value items). */
export const rewardItemFilterFor = (isRoot: boolean) =>
	isRoot
		? rewardItemFilter
		: { ...rewardItemFilter, function: { $not: VALUE_ITEM_FUNCTION_RE } };

/** Most of one reward item this staff member may attach. */
export const maxRewardQuantity = (isRoot: boolean) =>
	isRoot ? MAX_QUANTITY : NON_ROOT_MAX_REWARD_QUANTITY;

export interface RewardInput {
	itemId: string;
	quantity: number;
}

const ESCAPE_REGEX = /[.*+?^${}()|[\]\\]/gu;

/** Reward item search for the picker (legacy select2, min 3 characters). */
export async function searchRewardItems(
	query: string,
	{ isRoot = false, limit = 50 }: { isRoot?: boolean; limit?: number } = {}
) {
	const q = query.trim();
	if (q.length < 3) {
		return [];
	}
	const items = await StoreItemModel.find(
		{
			...rewardItemFilterFor(isRoot),
			name: { $options: "i", $regex: q.replace(ESCAPE_REGEX, "\\$&") },
		},
		{ image: 1, legacyId: 1, name: 1, quality: 1, type: 1 }
	)
		.sort({ type: 1, name: 1 })
		.limit(limit)
		.lean();
	return items.map((i) => ({
		id: String(i._id),
		image: i.image ?? "",
		legacyItemId: typeof i.legacyId === "number" ? i.legacyId : null,
		name: cleanItemText(i.name),
		quality: i.quality ?? "",
		type: i.type ?? "",
	}));
}

export interface RewardLine {
	itemId: string;
	name: string;
	quantity: number;
}

/**
 * Check the rewards a staff member attaches (types, Titanium, value items and
 * quantity caps for non-root) and return them with item names for the audit
 * log.
 */
export async function assertRewardItems(
	rewards: RewardInput[],
	{ isRoot = false }: { isRoot?: boolean } = {}
): Promise<RewardLine[]> {
	if (rewards.length === 0) {
		return [];
	}
	const ids = [...new Set(rewards.map((r) => r.itemId))];
	const items = await StoreItemModel.find(
		{ ...rewardItemFilter, _id: { $in: ids } },
		{ function: 1, name: 1 }
	).lean();
	if (items.length !== ids.length) {
		throw new ChallengeError("INVALID_INPUT", {
			message: "One or more reward items are not allowed.",
		});
	}
	if (
		!isRoot &&
		items.some((i) => VALUE_ITEM_FUNCTION_RE.test(String(i.function ?? "")))
	) {
		throw new ChallengeError("FORBIDDEN", {
			message:
				"Gift cards, Titan+ passes and EXP packs can only be attached by root.",
		});
	}
	const max = maxRewardQuantity(isRoot);
	for (const r of rewards) {
		if (!Number.isInteger(r.quantity) || r.quantity < 1 || r.quantity > max) {
			throw new ChallengeError("INVALID_INPUT", {
				message: `Reward quantity must be between 1 and ${max}.`,
			});
		}
	}
	const names = new Map(
		items.map((i) => [String(i._id), cleanItemText(i.name)])
	);
	return rewards.map((r) => ({
		itemId: r.itemId,
		name: names.get(r.itemId) ?? r.itemId,
		quantity: r.quantity,
	}));
}

/** "3 × Name Tag, 1 × Trail" for the staff audit log. */
export const describeRewards = (lines: RewardLine[]) =>
	lines.length === 0
		? "no item rewards"
		: lines.map((l) => `${l.quantity} × ${l.name}`).join(", ");
