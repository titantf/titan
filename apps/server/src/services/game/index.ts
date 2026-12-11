// Game API v1 services (docs/game/ARCHITECTURE.md §11). Importing this module
// registers the foundation and every domain (pre-wired; do not reorder) so
// the registry is complete before any route is served. Domains edit only
// their own `./<domain>/**`.

import { register as registerCasino } from "./casino";
import { register as registerChallengesContracts } from "./challenges-contracts";
import { registerFoundation } from "./core/foundation";
import { register as registerEconomy } from "./economy";
import { register as registerFarm } from "./farm";
import { register as registerItems } from "./items";
import { register as registerMaps } from "./maps";
import { register as registerPlayersChat } from "./players-chat";
import { register as registerPresentationGamemodes } from "./presentation-gamemodes";
import { register as registerQuestsLaw } from "./quests-law";
import { register as registerServerAdmin } from "./server-admin";
import { register as registerStore } from "./store";

let registered = false;

/** Idempotent: registers the foundation, then each domain once. */
export function registerGame(): void {
	if (registered) {
		return;
	}
	registered = true;
	registerFoundation();
	registerPlayersChat();
	registerEconomy();
	registerItems();
	registerStore();
	registerQuestsLaw();
	registerChallengesContracts();
	registerCasino();
	registerServerAdmin();
	registerPresentationGamemodes();
	registerFarm();
	registerMaps();
}

registerGame();
