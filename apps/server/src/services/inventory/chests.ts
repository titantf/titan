// use_chest.php and craft_set.php: open a chest (one random drop, 3% chance of
// the next rarity) and craft a full trading-card series into supply crates.
import type { ChestResult, CraftReward } from "@hype/contracts/inventory";
import type { StoreItem } from "@hype/db";
import { StoreItemModel } from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";
import { maybeDropSet } from "../chemistry/sources";
import {
	CARD_SERIES,
	CHEST_UPGRADE_THRESHOLD,
	DROP_EXCLUDED_FUNCTION_RE,
	legacyIdFilter,
	nextRarity,
	SEASONAL_CHESTS,
	SUPPLY_CRATE_ROLLS,
	SUPPLY_EXCLUSIVE_RANGE,
	toItemDefView,
} from "./catalog";
import { InventoryError } from "./errors";
import { itemRefs, recordUnboxed } from "./found";
import { endCopy } from "./item-gateway";
import type { Id, Owner } from "./items";
import {
	consumeAndRelease,
	grantItems,
	loadOwned,
	pickRandomItem,
} from "./items";
import { pruneLoadout } from "./loadout";
import { sortSpec } from "./sort";
import type { UseOrigin } from "./use";
import { droppableFilter } from "./variants";

/* --------------------------------- chests --------------------------------- */

/** Base drop filter: no gift cards / EXP packs / fragments, nothing `isNeverDropped`. */
const dropBase = () => ({
	function: { $not: DROP_EXCLUDED_FUNCTION_RE },
	...droppableFilter(),
});

/** Candidate filter for a chest (use_chest.php), or null if it cannot be opened. */
export function chestDropFilter(
	chest: Pick<StoreItem, "function" | "quality">,
	upgrade: boolean
): Record<string, unknown> | null {
	const fn = chest.function ?? "";
	if (fn === "Chest") {
		const quality = upgrade
			? nextRarity(chest.quality ?? "Common")
			: (chest.quality ?? "Common");
		return {
			...dropBase(),
			price: { $ne: 0 },
			quality: quality === "Titanium" ? "__none__" : quality,
		};
	}
	const seasonal = SEASONAL_CHESTS[fn];
	if (seasonal) {
		return { $and: [dropBase(), legacyIdFilter(seasonal)] };
	}
	return null;
}

/**
 * use_chest.php: consume the chest and grant one random item (3% chance of
 * next rarity). `origin.surface`: where the player watches it open.
 */
export function openChest(
	owner: Owner,
	inventoryId: Id,
	origin: UseOrigin = {}
): Promise<ChestResult> {
	return withTransaction(async (session) => {
		const { item: chest } = await loadOwned(owner, inventoryId, session);
		// rand(1, 100) > 97
		const upgraded =
			chest.function === "Chest" && randomInt(1, 101) > CHEST_UPGRADE_THRESHOLD;
		const filter = chestDropFilter(chest, upgraded);
		if (!filter) {
			throw new InventoryError(
				400,
				"NOT_A_CHEST",
				"This item cannot be opened."
			);
		}
		const reward = await pickRandomItem(filter, session);
		if (!reward) {
			throw new InventoryError(
				400,
				"CHEST_EMPTY",
				"This chest has no possible contents right now. It was not consumed."
			);
		}
		await consumeAndRelease(owner, inventoryId, chest._id, session, {
			event: "used",
			via: "opened",
		});
		const newIds = await grantItems(owner, reward._id, 1, session, {
			cause: {
				origin: "chest",
				ref: { id: inventoryId, type: "InventoryItem" },
				server: origin.server,
				sourceItemId: chest._id,
			},
		});
		// The player watches it open there, so the found-items entry is seen.
		await recordUnboxed(
			owner,
			itemRefs(newIds, reward._id),
			origin.surface ?? "web",
			session
		);
		const [newId] = newIds;
		// Rare bonus Chemistry Set (CHEMISTRY_RULES.chestDrop), same transaction.
		const chemistrySet = await maybeDropSet(owner, chest, session);
		return {
			chemistrySet,
			chestId: String(inventoryId),
			inventoryId: String(newId),
			item: toItemDefView(reward),
			upgraded,
		};
	});
}

/* ------------------------------ trading cards ----------------------------- */

/** craft_set.php: consume one of each card of the series → 10 supply crate rewards. */
export function craftSet(
	owner: Owner,
	seriesId: number
): Promise<CraftReward[]> {
	const series = CARD_SERIES.find((s) => s.id === seriesId);
	if (!series) {
		return Promise.reject(
			new InventoryError(404, "SERIES_NOT_FOUND", "This set does not exist.")
		);
	}
	return withTransaction(async (session) => {
		const cards = await StoreItemModel.find(
			legacyIdFilter(series.set),
			{
				_id: 1,
			},
			{ session }
		).lean();
		if (cards.length === 0) {
			throw new InventoryError(
				404,
				"SERIES_NOT_FOUND",
				"This set does not exist."
			);
		}
		for (const card of cards) {
			// Prefer unfavourited duplicates (legacy DELETE ... LIMIT 1).
			// biome-ignore lint/performance/noAwaitInLoops: sequential writes on one transaction session
			const removed = await endCopy(
				{ itemId: card._id, userId: owner.userId },
				{ event: "used", via: "craft" },
				session,
				sortSpec(["favourite", 1], ["_id", 1])
			);
			if (!removed) {
				throw new InventoryError(
					400,
					"INCOMPLETE_SET",
					"You do not have every card of this set."
				);
			}
		}
		await pruneLoadout(owner.userId, {
			itemIds: cards.map((card) => card._id),
			session,
		});
		const rewards: CraftReward[] = [];
		for (const [index, [rarity, min, max]] of SUPPLY_CRATE_ROLLS.entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential writes on one transaction session
			const reward = await pickRandomItem(
				{
					$or: [
						{
							function: { $not: DROP_EXCLUDED_FUNCTION_RE },
							price: { $gt: 0 },
						},
						{
							legacyId: {
								$gte: SUPPLY_EXCLUSIVE_RANGE[0],
								$lte: SUPPLY_EXCLUSIVE_RANGE[1],
							},
						},
					],
					quality: rarity,
					...droppableFilter(),
				},
				session
			);
			if (!reward) {
				throw new InventoryError(
					400,
					"CRATE_EMPTY",
					"The supply crate has no possible contents right now. Nothing was consumed."
				);
			}
			const quantity = randomInt(min, max + 1);
			const ids = await grantItems(owner, reward._id, quantity, session, {
				cause: { activity: "card-set", origin: "craft" },
			});
			await recordUnboxed(owner, itemRefs(ids, reward._id), "web", session);
			rewards.push({ item: toItemDefView(reward), quantity, slot: index + 1 });
		}
		return rewards;
	});
}
