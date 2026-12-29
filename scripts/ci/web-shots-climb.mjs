// Test data of the Climb (#514) for the Web shots workflow, the set
// "climb-hat" of web-shots-fixtures.mjs: a made-up player wears Bill's Hat
// with Burning Flames on every class, on /arcade/climb. The page asks for the
// hats and the saved look by itself, so no "refetch" is needed. A run is not
// saved: its writes are blocked, and the page climbs a tower of its own.

import { climbMidnight } from "./web-shots-climb-midnight.mjs";

const CLASSES = [
	"scout",
	"soldier",
	"pyro",
	"demoman",
	"heavy",
	"engineer",
	"medic",
	"sniper",
	"spy",
];

const HAT = {
	defindex: 126,
	name: "Bill's Hat",
	position: "head",
	quality: 5,
	slot: "cosmetic",
	unusual: 13,
	unusualName: "Burning Flames",
};

/** The last id the API takes; no titan.tf player has it. */
const STEAM_ID = "76561199999999999";

const LOOK = /^\/api\/climb\/look$/;

/** The set for one test player. */
const climbHat = () => {
	let look = { cls: "pyro", team: "red" };
	return {
		reads: {
			"/api/climb/look": () => ({ look }),
			"/api/tf2/steam/me/equipped": () => ({
				classes: Object.fromEntries(CLASSES.map((cls) => [cls, [HAT]])),
				fetchedAt: new Date().toISOString(),
				private: false,
				stale: false,
				steamId: STEAM_ID,
			}),
		},
		writes: [
			{
				answer: (_match, picked) => {
					look = picked;
					return { look };
				},
				method: "PUT",
				path: LOOK,
			},
		],
	};
};

/** The sets of the Climb by name, for web-shots-fixtures.mjs. */
export const climbSets = {
	"climb-hat": climbHat,
	"climb-midnight": climbMidnight,
};
