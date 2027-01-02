// Game domain: items — owned by the items domain (docs/game/ARCHITECTURE.md §15.2).
//
// Registers (called once by ../index.ts):
// - events `items.delete`, `items.favourite`, `items.sell` (./inventory),
//   `items.equip`, `items.unequip`, `items.unequipAll`, `items.preset.set`,
//   `items.loadout.reroll` (./loadout, rolls in ./rolls),
//   `items.loadout.moment` (./loadout-moment, #2024), `items.tradeLink` (./trade),
//   `items.found.claim` (./found), `items.weapon.keep` (./weapons, #1348),
//   `items.head.keep` (./heads, #883);
//   `items.weapon.wear` (./weapon-wear, #1599),
//   `items.weapon.lend` (./weapon-lend, #7016),
//   `items.weapon.find` (./weapon-finds, #1838),
//   `items.loadout.count` (./loadout-counts, #1911),
//   `items.loadout.worn` (./random-worn, #2285),
//   `items.pet.feed`, `items.pet.rename` (./pets, #1608),
//   `items.pet.title` (./pets, #1949),
//   `items.stray.next`, `items.stray.feed`, `items.stray.gone` (./strays, #3610),
//   `items.pet.trip.send`, `items.pet.trip.again`, `items.pet.trip.collect`
//   (./trips, #6995),
//   `items.stadium.place`, `items.stadium.challenge`, `items.stadium.feed`,
//   `items.stadium.callBack` (./stadiums, #6994);
// - snapshot sections `inventory` (private) (./sections) and `loadout`
//   (public, ./loadout-section) plus rev watches so website changes reach the game;
// - the active TF2 loadouts (./tf2-loadouts, #1726), told through `loadout`;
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
import { registerHeadEvents } from "./heads";
import { registerInventoryEvents } from "./inventory";
import { registerLoadoutEvents } from "./loadout";
import { registerLoadoutCountEvent } from "./loadout-counts";
import { registerLoadoutMomentEvent } from "./loadout-moment";
import { loadLoadoutSection } from "./loadout-section";
import { registerPetEvents } from "./pets";
import { registerLoadoutWornEvent } from "./random-worn";
import { loadInventorySection } from "./sections";
import { registerStadiumEvents } from "./stadiums";
import { registerStrayEvents } from "./strays";
import { registerTradeEvents } from "./trade";
import { registerTripEvents } from "./trips";
import { registerWeaponFindEvent } from "./weapon-finds";
import { registerWeaponLendEvent } from "./weapon-lend";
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
	registerLoadoutCountEvent();
	registerLoadoutMomentEvent();
	registerLoadoutWornEvent();
	registerTradeEvents();
	registerFoundEvents();
	registerWeaponEvents();
	registerHeadEvents();
	registerWeaponFindEvent();
	registerWeaponWearEvent();
	registerWeaponLendEvent();
	registerPetEvents();
	registerStrayEvents();
	registerTripEvents();
	registerStadiumEvents();

	// A sale can never pay more than the shop's buy-back ceiling; the zod schema
	// already bounds it, the hook keeps a defensive cap on client-supplied price
	// expectations.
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
		// Nor for the kills of a Strange item (#316), counted for every batch.
		// Nor for a worn pet that gets older and hungrier every minute (#1608):
		// who changes its level or hunger state says so. Nor for the levels of
		// equipped items (#300): the game reads them when one is looked at.
		// Nor for a weapon that is out on a server (#7016): that server says so.
		ignoreFields: [
			"level",
			"levelXp",
			"pet.food",
			"pet.xp",
			"strange.kills",
			"updatedAt",
			"weapon.durability",
			"weapon.lentUntil",
		],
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
	// A TF2 loadout picked, edited or taken off on the site or in game (#1726).
	registerRevWatch({
		beforeImage: true,
		collection: "tf2_active_loadouts",
		keyOf: userIdKey,
		sections: ["loadout"],
	});
	// A preset named, tied to a class, locked or set to shuffle (#2024).
	registerRevWatch({
		collection: "loadout_presets",
		keyOf: steamIdKey,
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
		fields: ["gameSettings", "serverPresets"],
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
