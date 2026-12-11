// The creation kinds the server stores. Loadouts are the one kind in use:
// the shared contract, where its browse filter looks, and the item catalog
// check. A kind is added here together with its routes and its screens.

import { loadoutContract } from "@hype/contracts/tf2-creations/loadout";
import type { ClassItems } from "../catalog/class-items";
import { createClassItems } from "../catalog/class-items";
import { tf2JsonSource } from "../catalog/source";
import type { CreationKindConfig } from "./kind";
import { checkLoadoutAgainstCatalog } from "./loadout-check";
import type { CreationService } from "./service";
import { createCreationService } from "./service";

export function loadoutKind(
	catalog: ClassItems
): CreationKindConfig<typeof loadoutContract> {
	return {
		check: (payload) => checkLoadoutAgainstCatalog(catalog, payload),
		contract: loadoutContract,
		filterPaths: { class: "payload.class" },
	};
}

let loadouts: CreationService | undefined;

/** The running server's loadout service, over its one TF2 file source. */
export function loadoutService(): CreationService {
	loadouts ??= createCreationService(
		loadoutKind(createClassItems(tf2JsonSource()))
	);
	return loadouts;
}
