// Test data of the Petdex (#3608) for the Web shots workflow, the set
// "petdex": a made-up player with 26 pets who found 23 species, on
// - /pets: their progress on top, "Show details", and a dark outline for a
//   species they did not find yet,
// - /pets/seal and /pets/balloonicorn: their own pets of it.
// Everything else on the page is the live one.

import { petAt } from "./web-shots-breeding.mjs";
import { weapondex } from "./web-shots-weapons.mjs";

/** How many species hatched from eggs when this was written. */
const SPECIES = 161;
/** The page's own word for "nobody is signed in". */
const VISITOR = /\\"signedIn\\":false/g;
const COLOURS =
	"FF6B6B FFA94D FFE066 8CE99A 63E6BE 74C0FC 9775FA F783AC C0A080 808890 F1F3F5";
const RARITIES = ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic"];
const EFFECTS = [
	{ id: 13, name: "Burning Flames" },
	{ id: 17, name: "Sunbeams" },
];
const OWNER = {
	avatar: "",
	isOwner: true,
	maxSlots: 1000,
	name: "TEST DATA",
	privateInventory: false,
	steamId: "0",
};

const book = () => ({
	colours: COLOURS.split(" ").map((colour, at) => ({
		colour,
		found: at % 3 !== 2,
	})),
	owner: OWNER,
	rarities: RARITIES.map((rarity, at) => ({ found: at < 5, rarity })),
	species: Array.from({ length: SPECIES }, (_, at) => ({
		found: at % 7 === 0,
		id: at + 1,
		name: "",
		now: at % 14 === 0 ? 1 : 0,
	})),
	unusual: { found: EFFECTS, total: 40 },
});

const mineOf = (slug) => {
	const all = Array.from({ length: 26 }, (_, at) => petAt(at).own);
	const pets = all.filter(({ item }) => item.image.endsWith(`/${slug}.webp`));
	return { pets, total: pets.length };
};

export const petdex = (viewer) => () => ({
	pages: [(html) => html.replace(VISITOR, '\\"signedIn\\":true')],
	reads: {
		"/api/core/viewer": () => viewer,
		"/api/pets/book/me": book,
		"/api/pets/dex/balloonicorn/mine": () => mineOf("balloonicorn"),
		"/api/pets/dex/seal/mine": () => mineOf("seal"),
	},
	writes: [],
});

/** The sets of the Petdex and of the Weapondex. */
export const dexSets = (viewer) => ({
	petdex: petdex(viewer),
	weapondex: weapondex(viewer),
});
