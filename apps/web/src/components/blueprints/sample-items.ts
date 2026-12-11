// SAMPLE DATA, all made up: item definitions for the Blueprints preview,
// real item art under made-up names and qualities.
import type { CraftItemDef } from "./types";

const def = (
	itemId: string,
	name: string,
	quality: string,
	type: string,
	image: string
): CraftItemDef => ({
	image: `images/${image}.png`,
	itemId,
	name,
	quality,
	type,
});

const trail = (id: string, name: string, quality: string, file: string) =>
	def(id, `${name} Trail`, quality, "Trail", `items/trails/${file}`);
const use = (id: string, name: string, quality: string, file: string) =>
	def(id, name, quality, "Consumable", `items/consumables/${file}`);

export const ITEMS = {
	abyss: use("e6", "Abyss Break", "Epic", "abyss_break"),
	arrowRainbow: trail("e4", "Arrow Rainbow", "Epic", "arrowrainbow"),
	basket: use("u5", "Basket of Eggs", "Uncommon", "basket_of_eggs"),
	beast: use("l4", "Beast Soul", "Legendary", "beast_soul"),
	beerMug: trail("u2", "Beer Mug", "Uncommon", "beermug"),
	biohazard: trail("r3", "Biohazard", "Rare", "biohazard"),
	blade: trail("r5", "Blade", "Rare", "blade"),
	blueLightning: trail("r2", "Blue Lightning", "Rare", "bluelightning"),
	bullets: trail("c3", "Bullets", "Common", "bullets"),
	candies: trail("c2", "Candies", "Common", "candies"),
	chest: def(
		"chest",
		"Supply Chest",
		"Rare",
		"Chest",
		"items/miscellaneous/chest"
	),
	colorBolt: trail("r1", "Color Bolt", "Rare", "colorbolt"),
	cookies: trail("c1", "Cookies", "Common", "cookies"),
	crate: def(
		"crate",
		"Supply Crate",
		"Legendary",
		"Chest",
		"items/miscellaneous/chest_summer2017"
	),
	crown: trail("r4", "Crown", "Rare", "crown"),
	dna: trail("e1", "DNA", "Epic", "dna2"),
	donuts: trail("u1", "Donuts", "Uncommon", "donuts"),
	doubleRainbow: trail("e3", "Double Rainbow", "Epic", "doublerainbow"),
	doubleXp: def(
		"xp2",
		"Double XP Elixir",
		"Uncommon",
		"Consumable",
		"items/cheatcodes/double-xp-elixir"
	),
	dragon: trail("l1", "Dragon", "Legendary", "dragon"),
	dust: def("dust", "Scrap Dust", "Common", "Material", "items/dust"),
	energyBall: trail("e2", "Energy Ball", "Epic", "energyball"),
	entryTicket: use("c5", "Entry Ticket", "Common", "entry_ticket"),
	escapeTicket: use("u6", "Escape Ticket", "Uncommon", "escape_ticket"),
	fairyLights: trail("u3", "Fairy Lights", "Uncommon", "christlights"),
	fragment: def(
		"fragment",
		"Supply Chest Fragment",
		"Common",
		"Material",
		"items/miscellaneous/supply_chest_fragment"
	),
	magicCircle: use("e5", "Magic Circle", "Epic", "magic_circle"),
	midnight: use("l2", "Eternal Midnight", "Legendary", "eternal_midnight"),
	pandora: use("l5", "Pandora's Camp", "Legendary", "pandoras_camp"),
	queueCutter: use("u4", "Queue Cutter", "Uncommon", "queuecutter"),
	reanimator: use("r7", "Reanimator", "Rare", "reanimator"),
	refined: def(
		"refined",
		"Refined Dust",
		"Uncommon",
		"Material",
		"items/consumables/glowing_dust"
	),
	saxxy: use("l3", "Saxxy", "Legendary", "saxxy"),
	smokeBomb: use("c4", "Smoke Bomb", "Common", "smoke_bomb"),
	spaceWarp: use("r6", "Space Warp", "Rare", "space_warp"),
	titaniumCrown: trail("t1", "Crown", "Titanium", "crown"),
	tripleXp: def(
		"xp3",
		"Triple XP Elixir",
		"Rare",
		"Consumable",
		"items/cheatcodes/triple-xp-elixir"
	),
} as const;

const CLASSES = [
	"Scout",
	"Soldier",
	"Pyro",
	"Demoman",
	"Heavy",
	"Engineer",
	"Medic",
	"Sniper",
	"Spy",
] as const;

/** Trading cards, Series 1 "The Nine": one card per class. */
export const CARDS: CraftItemDef[] = CLASSES.map((name) =>
	def(
		`card-${name.toLowerCase()}`,
		`${name} Card`,
		"Uncommon",
		"Trading Card",
		`tradingcards/series1/${name.toLowerCase()}`
	)
);
