// Game domain: items — owned by the items domain (docs/game/ARCHITECTURE.md §15.2).
//
// Registers (called once by ../index.ts):
// - events `items.delete`, `items.favourite`, `items.sell` (./inventory),
//   `items.equip`, `items.unequip`, `items.unequipAll`, `items.preset.set`,
//   `items.loadout.reroll` (./loadout, rolls in ./rolls), `items.tradeLink` (./trade),
//   `items.found.claim` (./found), `items.weapon.keep` (./weapons, #1348),
//   `items.weapon.wear` (./weapon-wear, #1599);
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
import { registerWeaponWearEvent } from "./weapon-wear";
import { registerWeaponEvents } from "./weapons";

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
	registerWeaponEvents();
	registerWeaponWearEvent();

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
		// Wear is saved for every weapon after every wave (#1599) and neither
		// section carries it: do not send the whole inventory again for it.
		ignoreFields: ["updatedAt", "weapon.durability"],
		keyOf: steamIdKey,
		sections: ["inventory", "loadout"],
	});
	registerRevWatch({
		beforeImage: true,
		collection: "store_loadout",
		keyOf: userIdKey,
		// "profile" too: the Title slot (77) is the player's game tag (#945),
		// and a title copy that is sold, traded or revoked leaves the slot
		// from paths that never touch the game. The lookup has no slot field,
		// so every loadout write re-sends the (small) profile section.
		sections: ["loadout", "profile"],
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
	// A player's own Gravestone Message shows only while Titan+ is on (#255).
	registerRevWatch({
		collection: "profiles",
		fields: ["plusUntil"],
		keyOf: steamIdKey,
		sections: ["loadout"],
	});
	// The owner's own text of a blank text item, written or removed.
	registerRevWatch({
		beforeImage: true,
		collection: "item_texts",
		keyOf: userIdKey,
		sections: ["loadout"],
	});
}
