// Test data of the Weapondex (#4586) for the Web shots workflow, the set
// "weapondex": a made-up player who found eight weapons, on
// - /weapons: their progress on top and "Found" on those eight,
// - /weapons/scattergun and /weapons/rocket-launcher: their own copies.
// Everything else on the page is the live one.

/** The page's own word for "nobody is signed in". */
const VISITOR = /\\"signedIn\\":false/g;
const PICTURES = "/assets/tf/icons/backpack/weapons";

/**
 * TF2's numbers of the Backburner, Force-a-Nature, Eyelander, Scattergun,
 * Rocket Launcher, Flame Thrower, Medi Gun and Panic Attack.
 */
const FOUND = [40, 45, 132, 200, 205, 208, 211, 1153];

const SCATTERGUNS = [
	["Rapid Scattergun of Readiness", "Mythic", "mythic"],
	["Deadly Scattergun", "Rare", "base"],
	["Deep Scattergun of Haste", "Uncommon", "base"],
];
const ROCKET_LAUNCHERS = [
	["Rapid Rocket Launcher of Embers", "Exotic", "exotic"],
	["Soaring Rocket Launcher", "Common", "base"],
];

const mineOf = (copies, picture) => ({
	total: copies.length,
	weapons: copies.map(([title, rarity, tier], at) => ({
		id: `test-weapon-${at + 1}`,
		image: `${PICTURES}/${picture}.webp`,
		rarity,
		serial: 900_001 + at,
		tier,
		title,
	})),
});

export const weapondex = (viewer) => () => ({
	pages: [(html) => html.replace(VISITOR, '\\"signedIn\\":true')],
	reads: {
		"/api/core/viewer": () => viewer,
		"/api/weapons/found": () => ({ ids: FOUND }),
		"/api/weapons/rocket-launcher/mine": () =>
			mineOf(ROCKET_LAUNCHERS, "w_models/w_rocketlauncher"),
		"/api/weapons/scattergun/mine": () =>
			mineOf(SCATTERGUNS, "c_models/c_scattergun"),
	},
	writes: [],
});
