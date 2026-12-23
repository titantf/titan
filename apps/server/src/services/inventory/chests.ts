// use_chest.php and craft_set.php: open a chest (one random drop, 3% chance of
// the next rarity; two rolls with a Golden Key; a title or building title can
// come out Unusual, ./unusual.ts) and craft a full trading-card series into
// supply crates.
import type { ChestResult, CraftReward } from "@hype/contracts/inventory";
import { ITEM_QUALITIES, type ItemQuality } from "@hype/contracts/items";
import { unusualView } from "@hype/contracts/unusual-effect-list";
import { type StoreItem, StoreItemModel } from "@hype/db";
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
import { assertNotCollectable } from "./collectables";
import { InventoryError } from "./errors";
import { itemRefs, recordUnboxed } from "./found";
import { takeGoldenKey } from "./golden-key";
import { endCopy } from "./item-gateway";
import {
	type ClientSession,
	consumeAndRelease,
	grantItems,
	type Id,
	loadOwned,
	type Owner,
	pickRandomItem,
	type StoreItemDoc,
} from "./items";
import { copyLevelsOf } from "./levels";
import { pruneLoadout } from "./loadout";
import { sortSpec } from "./sort";
import { rollUnusual } from "./unusual";
import type { UseOrigin } from "./use";
import { droppableFilter } from "./variants";
import { assertNotWrapped, NOT_WRAPPED } from "./wrapped";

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

/** Higher rarity first, then the higher price (Golden Key, #1050). */
export function betterDrop<T extends Pick<StoreItem, "price" | "quality">>(
	a: T,
	b: T
): T {
	const rank = (i: T) => ITEM_QUALITIES.indexOf(i.quality as ItemQuality);
	if (rank(a) !== rank(b)) {
		return rank(b) > rank(a) ? b : a;
	}
	return (b.price ?? 0) > (a.price ?? 0) ? b : a;
}

/** What one roll of a chest gave. */
export interface ChestRoll {
	reward: Pick<StoreItem, "price" | "quality">;
	/** Effect id of a title that came out Unusual (#1449). */
	unusual?: number;
}

/**
 * The roll a Golden Key keeps: the rarer item (`betterDrop`); of two items of
 * one rarity an Unusual title goes before the higher price.
 */
export function betterRoll<T extends ChestRoll>(a: T, b: T): T {
	const unusualDiffers =
		(a.unusual === undefined) !== (b.unusual === undefined);
	if (a.reward.quality === b.reward.quality && unusualDiffers) {
		return b.unusual === undefined ? a : b;
	}
	return betterDrop(a.reward, b.reward) === a.reward ? a : b;
}

/**
 * One roll of a chest: its own upgrade chance, one random item, and for a
 * title or building title the chance that it is Unusual.
 */
async function rollChest(
	chest: Pick<StoreItem, "function" | "quality">,
	session: ClientSession
) {
	// rand(1, 100) > 97
	const upgraded =
		chest.function === "Chest" && randomInt(1, 101) > CHEST_UPGRADE_THRESHOLD;
	const filter = chestDropFilter(chest, upgraded);
	if (!filter) {
		throw new InventoryError(400, "NOT_A_CHEST", "This item cannot be opened.");
	}
	const reward = await pickRandomItem(filter, session);
	if (!reward) {
		throw new InventoryError(
			400,
			"CHEST_EMPTY",
			"This chest has no possible contents right now. It was not consumed."
		);
	}
	return { reward, unusual: rollUnusual(reward), upgraded };
}

/**
 * use_chest.php: consume the chest and grant one random item (3% chance of
 * next rarity). A waiting Golden Key is used up in the same transaction: the
 * chest rolls twice and the better item is granted. `origin.surface`: where
 * the player watches it open.
 */
export function openChest(
	owner: Owner,
	inventoryId: Id,
	origin: UseOrigin = {}
): Promise<ChestResult> {
	return withTransaction(async (session) => {
		const { item: chest, row } = await loadOwned(owner, inventoryId, session);
		assertNotCollectable(chest, "chest");
		assertNotWrapped(row, "opened");
		let roll = await rollChest(chest, session);
		let goldenKey: ChestResult["goldenKey"] = null;
		if (await takeGoldenKey(owner, session)) {
			const second = await rollChest(chest, session);
			const kept = betterRoll(roll, second);
			goldenKey = {
				other: toItemDefView((kept === roll ? second : roll).reward),
			};
			roll = kept;
		}
		const { reward, unusual, upgraded } = roll;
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
			unusual,
		});
		// The player watches it open there, so the found-items entry is seen.
		await recordUnboxed(
			owner,
			itemRefs(newIds, reward._id),
			origin.surface ?? "web",
			session
		);
		const [newId] = newIds;
		// The level this copy rolled, for the reveal (#852).
		const levels = await copyLevelsOf(newIds, session);
		// Rare bonus Chemistry Set (CHEMISTRY_RULES.chestDrop), same transaction.
		const chemistrySet = await maybeDropSet(owner, chest, session);
		return {
			chemistrySet,
			chestId: String(inventoryId),
			goldenKey,
			inventoryId: String(newId),
			item: toItemDefView(reward),
			level: levels.get(String(newId)) ?? null,
			unusual: unusualView(unusual),
			upgraded,
		};
	});
}

/* ------------------------------ trading cards ----------------------------- */

export type CardSeriesDef = (typeof CARD_SERIES)[number];

/** The set `seriesId`, or SERIES_NOT_FOUND. */
export function cardSeries(seriesId: number): CardSeriesDef {
	const series = CARD_SERIES.find((s) => s.id === seriesId);
	if (!series) {
		throw new InventoryError(
			404,
			"SERIES_NOT_FOUND",
			"This set does not exist."
		);
	}
	return series;
}

/** Every card of a set (catalog rows), or SERIES_NOT_FOUND. */
export async function seriesCards(
	series: CardSeriesDef,
	session: ClientSession
): Promise<StoreItemDoc[]> {
	const cards = await StoreItemModel.find(legacyIdFilter(series.set), null, {
		session,
	})
		.sort({ legacyId: 1 })
		.lean<StoreItemDoc[]>();
	if (cards.length === 0) {
		throw new InventoryError(
			404,
			"SERIES_NOT_FOUND",
			"This set does not exist."
		);
	}
	return cards;
}

/**
 * Use up one copy of every card (unfavourited duplicates first, legacy
 * DELETE ... LIMIT 1), or INCOMPLETE_SET.
 */
export async function consumeSet(
	owner: Owner,
	cards: readonly Pick<StoreItemDoc, "_id">[],
	session: ClientSession
): Promise<void> {
	for (const card of cards) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential writes on one transaction session
		const removed = await endCopy(
			// Never a wrapped present (#1351).
			{ itemId: card._id, userId: owner.userId, ...NOT_WRAPPED },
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
}

/** One supply crate: SUPPLY_CRATE_ROLLS random rewards granted to the owner. */
export async function openSupplyCrate(
	owner: Owner,
	session: ClientSession
): Promise<CraftReward[]> {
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
}

/** craft_set.php: consume one of each card of the series → 10 supply crate rewards. */
export async function craftSet(
	owner: Owner,
	seriesId: number
): Promise<CraftReward[]> {
	const series = cardSeries(seriesId);
	return await withTransaction(async (session) => {
		const cards = await seriesCards(series, session);
		await consumeSet(owner, cards, session);
		await pruneLoadout(owner.userId, {
			itemIds: cards.map((card) => card._id),
			session,
		});
		return await openSupplyCrate(owner, session);
	});
}
