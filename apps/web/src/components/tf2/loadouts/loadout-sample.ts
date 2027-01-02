// The loadout a wall's skeleton is measured from while the real ones load.
// It is never shown: Skullet lays it out unseen and draws bars and blocks in
// its place. Its name and maker are as long as a usual one, so the bars are
// too; it wears three weapons and three cosmetics, the two sides of the merc.

import type { LoadoutSummary } from "./loadout-queries";

const NO_ID = "000000000000000000000000";
const SOME_TIME = "2026-01-01T00:00:00.000Z";

function sampleLoadout(index: number): LoadoutSummary {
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
			items: [
				{ defindex: 18, slot: "primary" },
				{ defindex: 10, slot: "secondary" },
				{ defindex: 6, slot: "melee" },
				{ defindex: 30_001, slot: "cosmetic" },
				{ defindex: 30_002, slot: "cosmetic" },
				{ defindex: 30_003, slot: "cosmetic" },
			],
			schemaVersion: 1,
		},
		saveCount: 0,
		slug: `sample-${index}`,
		updatedAt: SOME_TIME,
		visibility: "public",
	};
}

const ROWS = Array.from({ length: 8 }, (_, index) => sampleLoadout(index));

/** `count` sample loadouts; the same array for the same count. */
const BY_COUNT = new Map<number, readonly LoadoutSummary[]>();

export function sampleLoadouts(count: number): readonly LoadoutSummary[] {
	let rows = BY_COUNT.get(count);
	if (!rows) {
		rows = ROWS.slice(0, count);
		BY_COUNT.set(count, rows);
	}
	return rows;
}
