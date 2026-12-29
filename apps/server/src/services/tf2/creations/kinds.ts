// The creation kinds the server stores: loadouts (the shared contract, where
// its browse filter looks, and the item catalog check), whole presets of the
// loadout page (the same check for each loadout) and MvM missions (a .pop file
// the Mission Maker writes; the contract's checks are all it needs, and a
// deleted one leaves review). A kind is added here together with its routes and its screens.

import { loadoutContract } from "@hype/contracts/tf2-creations/loadout";
import { missionContract } from "@hype/contracts/tf2-creations/mission";
import { presetContract } from "@hype/contracts/tf2-creations/preset";

import { endMissionReview } from "../../servers/mission-submissions/take-back";
import { createClassItems } from "../catalog/class-items";
import { tf2JsonSource } from "../catalog/source";
import { loadoutChanged, loadoutRemoved } from "./active";
import type { CreationKindConfig } from "./kind";
import {
	checkLoadoutAgainstCatalog,
	type LoadoutItemData,
} from "./loadout-check";
import { createLookData } from "./look-data";
import { type CreationService, createCreationService } from "./service";
import { withoutLostTaunts } from "./titan-taunts";

export function loadoutKind(
	data: LoadoutItemData
): CreationKindConfig<typeof loadoutContract> {
	return {
		check: (payload) => checkLoadoutAgainstCatalog(data, payload),
		contract: loadoutContract,
		filterPaths: { class: "payload.class" },
		fit: async (payload, userId) => {
			const [kept = payload] = await withoutLostTaunts(userId, [payload]);
			return kept;
		},
		onChange: loadoutChanged,
		onRemove: loadoutRemoved,
	};
}

export function presetKind(
	data: LoadoutItemData
): CreationKindConfig<typeof presetContract> {
	return {
		check: async (preset) => {
			const issues = await Promise.all(
				preset.loadouts.map((loadout) =>
					checkLoadoutAgainstCatalog(data, loadout)
				)
			);
			return issues.flatMap((some, at) =>
				some.map((issue) => ({
					...issue,
					path: `loadouts.${at}.${issue.path}`,
				}))
			);
		},
		contract: presetContract,
		filterPaths: {},
		fit: async (preset, userId) => ({
			...preset,
			loadouts: await withoutLostTaunts(userId, preset.loadouts),
		}),
	};
}

export const missionKind: CreationKindConfig<typeof missionContract> = {
	contract: missionContract,
	filterPaths: {},
	// Its maker can't take it back once the saved mission is gone.
	onRemove: async (record, session) => {
		await endMissionReview(record._id, session);
	},
};

let loadouts: CreationService | undefined;
let missions: CreationService | undefined;
let presets: CreationService | undefined;
let items: LoadoutItemData | undefined;

/** The item lists of the running server, over its one TF2 file source. */
function itemData(): LoadoutItemData {
	if (!items) {
		const source = tf2JsonSource();
		items = {
			catalog: createClassItems(source),
			looks: createLookData(source),
		};
	}
	return items;
}

/** The running server's loadout service. */
export function loadoutService(): CreationService {
	loadouts ??= createCreationService(loadoutKind(itemData()));
	return loadouts;
}

/** The running server's service of shared presets (#2031). */
export function presetService(): CreationService {
	presets ??= createCreationService(presetKind(itemData()));
	return presets;
}

/** The running server's MvM mission service (#919). */
export function missionService(): CreationService {
	missions ??= createCreationService(missionKind);
	return missions;
}
