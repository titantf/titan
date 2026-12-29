// Collection book data (load_collection.php, slot_item.php): XP per rarity
// for slotting an item and the sections the book shows. Static legacy tables;
// the views are built in ./collection-book.ts.
import type { LegacyIdSet } from "./catalog";

/** XP (score) awarded for slotting an item into the collection book (slot_item.php). */
export const COLLECTION_REWARDS: Record<string, number> = {
	Common: 10,
	Epic: 500,
	Legendary: 1000,
	Mythic: 5000,
	Rare: 100,
	Uncommon: 50,
};

/** Item-type sections (load_collection.php). */
export const COLLECTION_CATEGORIES: [string, string][] = [
	["Consumable", "Consumables"],
	["Battle Call", "Battle Cries"],
	["Death Cry", "Death Cries"],
	["Medic Cry", "Medic Calls"],
	["Name Tag", "Name Tags"],
	["Name Dye", "Name Paints"],
	["Chat Dye", "Chat Paints"],
	["Ubercharge Reaction", "Ubercharge Music"],
	["Taunt Reaction", "Taunt Music"],
	["Charge Reaction", "Charge Reactions"],
	["Emote", "Emotes"],
	["REM", "REMs"],
	["Trail", "Trails"],
	["Dispenser Theme", "Dispenser Music"],
];

/**
 * Heads of robots and bosses (#4163, #4593): no shop sells them, so they go by
 * the start of their `weaponKey` (game/items/heads.ts).
 */
export const COLLECTION_HEADS: readonly {
	key: string;
	starts: readonly string[];
	subtitle: string;
	title: string;
}[] = [
	{
		key: "heads-robots",
		starts: ["head:robot:", "head:giant:", "head:boss:", "head:buster"],
		subtitle: "Left by destroyed robots",
		title: "Robot Heads",
	},
	{
		key: "heads-ff2",
		starts: ["head:ff2:"],
		subtitle: "Left by beaten bosses",
		title: "Freak Fortress Heads",
	},
	{
		key: "heads-sf",
		starts: ["head:sf:"],
		subtitle: "From bosses you got away from or knocked out",
		title: "Slender Fortress Heads",
	},
];

/** Category sections skip the Grand Quest 2017 range. */
export const COLLECTION_CATEGORY_EXCLUDE: [number, number] = [2080, 2294];

export interface CollectionEventSection {
	key: string;
	note?: string;
	/** Needs no slotting: an Auto slot leaves it out (#1821). */
	optional?: boolean;
	set: LegacyIdSet;
	subtitle: string;
	title: string;
}

/** Special-series sections, in legacy display order. */
export const COLLECTION_EVENTS: CollectionEventSection[] = [
	{
		key: "quests",
		set: { ids: [3671, 3647, 3678], ranges: [[3672, 3674]] },
		subtitle: "Only from contracts and missions",
		title: "Contract Exclusives",
	},
	{
		key: "cards-1",
		set: { ranges: [[3201, 3209]] },
		subtitle: "Trading Cards",
		title: "Series 1: The Nine",
	},
	{
		key: "cards-2",
		set: { ranges: [[3801, 3808]] },
		subtitle: "Trading Cards",
		title: "Series 2: Titan Maps",
	},
	{
		key: "cards-3",
		set: { ranges: [[3821, 3827]] },
		subtitle: "Trading Cards",
		title: "Series 3: The Legends",
	},
	{
		key: "cards-4",
		set: {
			ranges: [
				[3873, 3900],
				[3955, 3989],
			],
		},
		subtitle: "Trading Cards · SFM art by AstralFaif",
		title: "Series 4: Titan EX",
	},
	{
		key: "cards-5",
		set: { ranges: [[3841, 3855]] },
		subtitle: "Trading Cards",
		title: "Series 5: Return of the Legends",
	},
	{
		key: "cards-6",
		set: { ranges: [[3861, 3872]] },
		subtitle: "Trading Cards",
		title: "Series 6: Machine Attacks",
	},
	{
		key: "promotions",
		set: { ids: [15, 3198] },
		subtitle: "2016-2019",
		title: "Exclusive Promotions",
	},
	{
		key: "circle-of-mysteries",
		set: { ranges: [[3660, 3668]] },
		subtitle: "2019",
		title: "Circle of Mysteries",
	},
	{
		key: "goodbye-2020",
		set: { ids: [3692, 3693] },
		subtitle: "2020",
		title: "Goodbye 2020",
	},
	{
		key: "april-fools-2019",
		set: { ids: [3659] },
		subtitle: "2019",
		title: "April Fools: Owner",
	},
	{
		key: "pewdiepie-2019",
		set: { ids: [3657, 3658] },
		subtitle: "2019",
		title: "Pewdiepie Update",
	},
	{
		key: "temperature-of-love-2019",
		set: { ranges: [[3650, 3656]] },
		subtitle: "2019",
		title: "Temperature of Love",
	},
	{
		key: "tour-of-destruction-2018",
		set: {
			ranges: [
				[3227, 3378],
				[3478, 3598],
			],
		},
		subtitle: "2018",
		title: "Tour of Destruction",
	},
	{
		key: "boss-birthday-2018",
		set: { ranges: [[2841, 3192]] },
		subtitle: "2018",
		title: "Boss's Birthday",
	},
	{
		key: "killing-camp-2018",
		note: "You don't have to slot these items: they were limited by the way they were handed out. Auto slot leaves them alone.",
		optional: true,
		set: { ranges: [[2525, 2784]] },
		subtitle: "2018",
		title: "Killing Camp",
	},
	{
		key: "santas-lottery-race-2017",
		set: { exclude: [2305], ranges: [[2304, 2502]] },
		subtitle: "2017",
		title: "Santa's Lottery Race",
	},
	{
		key: "grand-quest-2017",
		set: { ranges: [[2080, 2294]] },
		subtitle: "2017",
		title: "Grand Quest",
	},
	{
		key: "break-the-safe-2017",
		set: { ranges: [[1842, 2035]] },
		subtitle: "2017",
		title: "Break the Safe",
	},
	{
		key: "summer-wars-2017",
		set: { exclude: [1135], ranges: [[905, 1757]] },
		subtitle: "2017",
		title: "Summer Wars",
	},
];
