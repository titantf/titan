// Game domain: store — owned by the store domain (docs/game/ARCHITECTURE.md §15.2).
//
// Registers (called once by ../index.ts):
// - events `store.purchase`, `store.cart.add`, `store.use`, `store.consume`,
//   `store.consume.undelivered` (all class value);
// - the `chest` reward kind of the kernel (one chest item of a rarity);
// - a plausibility hook binding `store.consume.undelivered` to its install;
// - the server section `catalog` (rev + count; `GET /catalog` serves pages);
// - cheat codes: the player section `cheats` (active personal codes) and the
//   server section `cheats` (the shared code and its cooldown).
//
// Apart from `cheats` the store owns no player snapshot section: the plugins
// read `inventory.consumables`, `loadout.slots.*` (items) and
// `wallet.credits` (economy) through titan-api.
import {
	CatalogSectionSchema,
	CheatsSectionSchema,
	CheatsServerSectionSchema,
	storeCartAdd,
	storeConsume,
	storeConsumeUndelivered,
	storePurchase,
	storeUse,
} from "@hype/game-contract";

import {
	registerEvent,
	registerPlausibilityHook,
	registerServerSection,
	registerSnapshotSection,
} from "../core/registry";
import { registerRewardHandler } from "../core/rewards";
import { catalogSection } from "./catalog";
import { cheatsSection, cheatsServerSection } from "./cheats";
import {
	applyConsume,
	applyUndelivered,
	undeliveredPlausibility,
} from "./consume";
import { chestRewardHandler } from "./grants";
import { applyCartAdd, applyPurchase } from "./purchase";
import { applyUse } from "./use";

let registered = false;

/** Register the store domain's handlers. */
export function register(): void {
	if (registered) {
		return;
	}
	registered = true;

	registerEvent(storePurchase, (ctx, payload) => applyPurchase(ctx, payload));
	registerEvent(storeCartAdd, (ctx, payload) => applyCartAdd(ctx, payload));
	registerEvent(storeUse, (ctx, payload) => applyUse(ctx, payload));
	registerEvent(storeConsume, (ctx, payload) => applyConsume(ctx, payload));
	registerEvent(storeConsumeUndelivered, (ctx, payload) =>
		applyUndelivered(ctx, payload)
	);
	registerPlausibilityHook(
		storeConsumeUndelivered.type,
		undeliveredPlausibility
	);

	registerRewardHandler("chest", chestRewardHandler);

	registerServerSection("catalog", {
		load: () => catalogSection(),
		schema: CatalogSectionSchema,
	});
	registerServerSection("cheats", {
		load: ({ server }) => cheatsServerSection({ server }),
		schema: CheatsServerSectionSchema,
	});
	registerSnapshotSection("cheats", {
		load: ({ userId }) => cheatsSection({ userId }),
		schema: CheatsSectionSchema,
	});
}
