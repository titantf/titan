// The rolling reel shown while a chest opens: a strip of items this chest can
// contain, sampled the way the chest itself draws (uniformly from its pool,
// with the same chance of the next rarity on every tile). The reel is
// decoration and nothing more: the result is decided by `openChest`, on the
// server, and is already in the player's inventory before the reel stops.
import type { ChestReel } from "@hype/contracts/inventory";
import { StoreItemModel } from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";

import { CHEST_UPGRADE_THRESHOLD, toItemDefView } from "./catalog";
import { chestDropFilter } from "./chests";
import { InventoryError } from "./errors";
import type { Id, Owner } from "./items";
import { loadOwned } from "./items";

/** Tiles in one reel. The web lands the real result near the end of the strip. */
export const REEL_TILES = 40;

/** Chance in percent that a chest gives the next rarity (use_chest.php: rand(1, 100) > 97). */
export const CHEST_UPGRADE_CHANCE_PCT = 100 - CHEST_UPGRADE_THRESHOLD;

type ReelDoc = Parameters<typeof toItemDefView>[0];

/** Up to `size` random definitions matching `filter` (one bounded `$sample`). */
function sample(
	filter: Record<string, unknown>,
	size: number
): Promise<ReelDoc[]> {
	if (size <= 0) {
		return Promise.resolve([]);
	}
	return StoreItemModel.aggregate<ReelDoc>([
		{ $match: filter },
		{ $sample: { size } },
	]).exec();
}

/**
 * Filler tiles for the reel of one of the caller's own chests. Read-only: the
 * chest is not consumed and nothing is granted. Both pools come from
 * `chestDropFilter`, the ONE rule of what a chest can give: an item that rule
 * leaves out (gift cards, Titanium, and retired items once the staff editor
 * adds them to it) can never be on a reel either.
 */
export async function chestReel(
	owner: Owner,
	inventoryId: Id
): Promise<ChestReel> {
	const { item: chest } = await loadOwned(owner, inventoryId);
	const base = chestDropFilter(chest, false);
	if (!base) {
		throw new InventoryError(400, "NOT_A_CHEST", "This item cannot be opened.");
	}
	// Only plain chests can roll the next rarity (seasonal chests have a fixed pool).
	const rare = chest.function === "Chest" ? chestDropFilter(chest, true) : null;
	let upgrades = 0;
	if (rare) {
		for (let tile = 0; tile < REEL_TILES; tile += 1) {
			if (randomInt(1, 101) > CHEST_UPGRADE_THRESHOLD) {
				upgrades += 1;
			}
		}
	}
	const [pool, upgraded] = await Promise.all([
		sample(base, REEL_TILES),
		rare ? sample(rare, upgrades) : Promise.resolve([]),
	]);
	if (pool.length === 0) {
		throw new InventoryError(
			400,
			"CHEST_EMPTY",
			"This chest has no possible contents right now."
		);
	}
	// A small pool repeats to fill the strip.
	const tiles = Array.from(
		{ length: REEL_TILES },
		(_, index) => pool[index % pool.length] as ReelDoc
	);
	for (const item of upgraded) {
		tiles[randomInt(0, REEL_TILES)] = item;
	}
	return {
		items: tiles.map(toItemDefView),
		upgradeChancePct: rare ? CHEST_UPGRADE_CHANCE_PCT : 0,
	};
}
