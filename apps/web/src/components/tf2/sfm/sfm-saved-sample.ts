// What the wardrobe's Saved list is measured from while the account's
// loadouts load. It is never shown: Skullet lays it out unseen and draws bars
// in its place. Three of the player's own and two saved from others, the
// rows a usual first look holds.

import type { LoadoutSummary } from "../loadouts/loadout-queries";

const NO_ID = "000000000000000000000000";
const SOME_TIME = "2026-01-01T00:00:00.000Z";

function sampleRow(index: number): LoadoutSummary {
	return {
		createdAt: SOME_TIME,
		forkedFrom: null,
		id: `${NO_ID.slice(0, -2)}${String(index).padStart(2, "0")}`,
		kind: "loadout",
		name: "Loadout name here",
		owner: { avatar: "", id: NO_ID, name: "Player name", steamId: null },
		payload: {
			class: "soldier",
			held: "primary",
			items: [{ defindex: 18, slot: "primary" }],
			schemaVersion: 1,
		},
		saveCount: 0,
		slug: `sample-${index}`,
		updatedAt: SOME_TIME,
		visibility: "public",
	};
}

export interface SavedLists {
	/** The player's own loadouts, last edited first. */
	mine: readonly LoadoutSummary[];
	/** Other players' loadouts the player saved, last saved first. */
	saved: readonly LoadoutSummary[];
}

export const SAMPLE_SAVED: SavedLists = {
	mine: [0, 1, 2].map(sampleRow),
	saved: [3, 4].map(sampleRow),
};
