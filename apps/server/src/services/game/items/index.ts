// Game domain: items — owned by the items domain (docs/game/ARCHITECTURE.md §15.2).
//
// Registers (called once by ../index.ts):
// - events `items.delete`, `items.favourite`, `items.sell` (./inventory),
//   `items.equip`, `items.unequip`, `items.unequipAll`, `items.preset.set`,
//   `items.loadout.reroll` (./loadout, rolls in ./rolls), `items.tradeLink` (./trade);
// - snapshot sections `inventory` (private) and `loadout` (public)
//   (./sections) plus rev watches so website changes reach the game;
// - plausibility hooks (bounded payload values beyond the zod schemas).
//
// Read endpoints live in routes/game/domains/items.ts (./reads).
// Exported for other domains (§15.2): `rollRandomSlots` (re-roll random
// loadout slots inside another event, e.g. after a purchase equips an item).
import {
	InventorySectionSchema,
	LoadoutSectionSchema,
} from "@hype/game-contract";

import { GameRejection } from "../core/errors";
import {
	registerPlausibilityHook,
	registerRevWatch,
	registerSnapshotSection,
} from "../core/registry";
import { registerFoundEvents } from "./found";
import { registerInventoryEvents } from "./inventory";
import { registerLoadoutEvents } from "./loadout";
import { loadInventorySection, loadLoadoutSection } from "./sections";
import { registerTradeEvents } from "./trade";

export { rollRandomSlots } from "./rolls";

let registered = false;

const steamIdKey = (doc: Record<string, unknown>) =>
	typeof doc.steamId === "string" ? { steamId: doc.steamId } : null;
const userIdKey = (doc: Record<string, unknown>) =>
	doc.userId ? { userId: String(doc.userId) } : null;

/** Register the items domain's handlers. */
export function register(): void {
	if (registered) {
		return;
	}
	registered = true;

	registerInventoryEvents();
	registerLoadoutEvents();
	registerTradeEvents();
	registerFoundEvents();

	// A preset only exists for the 8 slots A–H and a sale can never pay more
	// than the shop's buy-back ceiling; the zod schemas already bound both, the
	// hook keeps a defensive cap on client-supplied price expectations.
	registerPlausibilityHook("items.sell", (_ctx, payload) => {
		const expected = (payload as { expectedPayoutCents?: number })
			.expectedPayoutCents;
		if (expected !== undefined && expected > 300_000) {
			throw new GameRejection("IMPLAUSIBLE", "Payout above the buy-back cap");
		}
	});

	registerSnapshotSection("inventory", {
		load: loadInventorySection,
		schema: InventorySectionSchema,
	});
	registerSnapshotSection("loadout", {
		load: loadLoadoutSection,
		schema: LoadoutSectionSchema,
	});

	// Website-side changes (market, trades, unboxing, equip on the website).
	registerRevWatch({
		beforeImage: true,
		collection: "store_inventory",
		keyOf: steamIdKey,
		sections: ["inventory", "loadout"],
	});
	registerRevWatch({
		beforeImage: true,
		collection: "store_loadout",
		keyOf: userIdKey,
		sections: ["loadout"],
	});
	registerRevWatch({
		collection: "game_loadout_rolls",
		keyOf: steamIdKey,
		sections: ["loadout"],
	});
	registerRevWatch({
		collection: "profiles",
		fields: ["maxSlots", "tradeUrl"],
		keyOf: steamIdKey,
		sections: ["inventory"],
	});
	registerRevWatch({
		collection: "profiles",
		fields: ["gameSettings"],
		keyOf: steamIdKey,
		sections: ["loadout"],
	});
}
