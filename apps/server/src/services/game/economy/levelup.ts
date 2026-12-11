// Level-up rewards (legacy `Client_LevelUp` / `Client_DropChest`,
// `titan/progression/function.sp:11-650`), plugged into the reward kernel with
// `registerLevelUpHook`: the kernel detects the level-up while applying XP and
// calls this inside the same event transaction. Random 1.00–50.00 credits (fair
// RNG), a chest whose rarity depends on the level, and a Mystery Box during the
// birthday month. The plugin shows the panel/sounds from the
// `economy.levelReward` notice.
import { StoreItemModel } from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";

import type { EventCtx } from "../core/registry";
import type { Reward } from "../core/rewards";
import type { ObjectId } from "../core/types";
import { localTime } from "./clock";

export type ChestRarity = "Common" | "Uncommon" | "Rare" | "Epic" | "Legendary";

/** Legacy chest item ids (`Item_Create(iClient, 870 | 2515..2518, ...)`). */
export const CHEST_ITEM_IDS: Readonly<Record<ChestRarity, number>> = {
	Common: 870,
	Epic: 2517,
	Legendary: 2518,
	Rare: 2516,
	Uncommon: 2515,
};

/** Legacy birthday (August) level-up bonus: Epic Mystery Box. */
export const BIRTHDAY_MYSTERY_BOX_ID = 2839;
const BIRTHDAY_MONTH = 8;

const RARE_LEVELS = new Set([10, 20, 30, 40, 60, 70, 80, 90]);

/** Chest rarity of a level (legacy modulo rules). */
export function chestRarity(level: number): ChestRarity {
	let l = level;
	if (l > 1000) {
		l %= 1000;
	}
	if (l > 100) {
		l %= 100;
	}
	if (l === 0) {
		return "Legendary";
	}
	if (l === 50) {
		return "Epic";
	}
	if (RARE_LEVELS.has(l)) {
		return "Rare";
	}
	return l % 2 === 0 ? "Uncommon" : "Common";
}

/** Credits of a level-up: uniform 1.00–50.00 dollars (legacy `GetRandomFloat(1.0, 50.0)`). */
export const levelUpCents = () => randomInt(100, 5001);

async function existingItem(ctx: EventCtx, legacyId: number) {
	return await StoreItemModel.findOne(
		{ legacyId },
		{ name: 1, quality: 1 },
		{ session: ctx.session }
	).lean();
}

export async function grantLevelUpRewards(
	ctx: EventCtx,
	input: { from: number; steamId: string; to: number; userId: ObjectId }
): Promise<void> {
	// Legacy: nothing at level 1, and one reward per crossing (the new level).
	if (input.to <= 1) {
		return;
	}
	const rarity = chestRarity(input.to);
	const cents = levelUpCents();
	const rewards: Reward[] = [{ cents, kind: "credits" }];
	const items: { name: string; quality: string }[] = [];
	const chest = await existingItem(ctx, CHEST_ITEM_IDS[rarity]);
	if (chest) {
		rewards.push({
			itemRef: String(CHEST_ITEM_IDS[rarity]),
			kind: "item",
			qty: 1,
		});
		items.push({ name: chest.name, quality: chest.quality ?? rarity });
	} else {
		ctx.audit({ levelUpChestMissing: CHEST_ITEM_IDS[rarity] });
	}
	if (localTime(ctx.occurredAt, ctx.server.region).month === BIRTHDAY_MONTH) {
		const box = await existingItem(ctx, BIRTHDAY_MYSTERY_BOX_ID);
		if (box) {
			rewards.push({
				found: { method: "birthday" },
				itemRef: String(BIRTHDAY_MYSTERY_BOX_ID),
				kind: "item",
				qty: 1,
			});
			items.push({ name: box.name, quality: box.quality ?? "Epic" });
		}
	}
	await ctx.rewards.grant(input.userId, rewards, { reason: "levelUp" });
	ctx.notice(input.steamId, "economy.levelReward", {
		cents,
		chest: rarity,
		from: input.from,
		items,
		level: input.to,
	});
}
