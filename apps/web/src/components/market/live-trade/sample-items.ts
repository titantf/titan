// Sample players and inventories for the live trade preview page
// (/live-trade-preview). Made-up names, items and prices: nothing here comes
// from the live site.
import type {
	InviteCandidate,
	TradeBalance,
	TradeItem,
	TradePlayer,
	ValueSource,
} from "./types";

const DAY_MS = 86_400_000;

const player = (
	index: number,
	name: string,
	joinedDaysAgo: number,
	tradesCompleted: number,
	now: number
): TradePlayer => ({
	avatar: `/demo/avatars/0${index % 8}.svg`,
	joinedAt: new Date(now - joinedDaysAgo * DAY_MS).toISOString(),
	legacyId: null,
	name,
	nameColor: "",
	steamId: `7656119800000${index}`,
	tradesCompleted,
	userId: `sample-player-${index}`,
});

export const sampleViewer = (now: number) =>
	player(3, "rocketjumper", 812, 46, now);
/** The other player: a new account, so the "joined 2 days ago" note shows. */
export const samplePartner = (now: number) => player(0, "Mika", 2, 0, now);

export const sampleCandidates = (now: number): InviteCandidate[] => [
	{
		busy: false,
		note: "Online, traded with you 3 times",
		user: samplePartner(now),
	},
	{
		busy: false,
		note: "Online, on Titan 2Fort",
		user: player(1, "Dustbowl Dan", 420, 19, now),
	},
	{
		busy: true,
		note: "In a live trade",
		user: player(5, "Heavy Lunch", 96, 7, now),
	},
	{
		busy: false,
		note: "Online",
		user: player(6, "Granary Gran", 1310, 122, now),
	},
];

type Row = [
	id: string,
	quality: string,
	name: string,
	type: string,
	image: string,
	value: number | null,
	source?: ValueSource,
];

const toItem = ([id, quality, name, type, image, value, source]: Row) => {
	const out: TradeItem = {
		inventoryItemId: id,
		item: {
			description: "Sample item.",
			id: `def-${id}`,
			image: `images/items/${image}`,
			legacyId: null,
			name,
			price: 0,
			quality,
			type,
		},
		tradable: true,
		value,
		valueSource: value === null ? null : (source ?? "sales"),
	};
	return out;
};

const VIEWER_ROWS: Row[] = [
	["v-crown", "Legendary", "Crown Trail", "Trail", "trails/crown.png", 1850],
	["v-key-1", "Common", "Chest Key", "Key", "key.png", 250],
	["v-key-2", "Common", "Chest Key", "Key", "key.png", 250],
	["v-key-3", "Common", "Chest Key", "Key", "key.png", 250],
	["v-skull", "Titanium", "Skull Charm", "Charm", "skull.png", 5200],
	[
		"v-saxxy",
		"Legendary",
		"Golden Saxxy",
		"Consumable",
		"consumables/saxxy.png",
		2400,
	],
	[
		"v-dragon",
		"Mythic",
		"Dragon Trail",
		"Trail",
		"trails/disorderdragonv2.png",
		4200,
	],
	[
		"v-bolt",
		"Epic",
		"Blue Lightning Trail",
		"Trail",
		"trails/bluelightning.png",
		920,
	],
	[
		"v-spell",
		"Epic",
		"Spellbook",
		"Consumable",
		"spellbook.png",
		780,
		"listing",
	],
	["v-buds", "Rare", "Earbuds", "Cosmetic", "miscellaneous/earbuds.png", 640],
	["v-pass", "Rare", "Raid Pass", "Pass", "miscellaneous/raid_pass.png", 450],
	[
		"v-chest-1",
		"Rare",
		"Supply Chest",
		"Chest",
		"miscellaneous/chest.png",
		300,
	],
	[
		"v-chest-2",
		"Rare",
		"Supply Chest",
		"Chest",
		"miscellaneous/chest.png",
		300,
	],
	[
		"v-strange",
		"Uncommon",
		"Strangifier",
		"Tool",
		"miscellaneous/strangifier.png",
		180,
		"shop",
	],
	["v-sandvich", "Uncommon", "Sandvich", "Consumable", "sandvich.png", 120],
	["v-soul", "Exotic", "Lost Soul", "Charm", "soul.png", null],
	["v-bottle", "Common", "Bottle", "Consumable", "bottle.png", 35],
	[
		"v-expander",
		"Common",
		"Backpack Expander",
		"Tool",
		"miscellaneous/backpack_expander.png",
		90,
		"shop",
	],
];

const PARTNER_ROWS: Row[] = [
	[
		"p-show",
		"Legendary",
		"Showstopper Taunt Effect",
		"Taunt Effect",
		"taunt_effect_3.png",
		1246,
	],
	// The look-alike: same name and picture, lower quality.
	[
		"p-show-rare",
		"Rare",
		"Showstopper Taunt Effect",
		"Taunt Effect",
		"taunt_effect_3.png",
		310,
	],
	["p-bolt", "Epic", "Colour Bolt Trail", "Trail", "trails/colorbolt.png", 880],
	[
		"p-respawn",
		"Rare",
		"Respawn Effect",
		"Respawn Effect",
		"respawn_effect_3.png",
		400,
	],
	[
		"p-uber",
		"Sacred",
		"Ubercharge Effect",
		"Ubercharge Effect",
		"ubercharge_effect_2.png",
		3100,
	],
	["p-boo", "Epic", "Ghost Trail", "Trail", "trails/boo.png", 700],
	["p-gift", "Common", "Gift", "Consumable", "gift.png", 60],
	[
		"p-box",
		"Uncommon",
		"Mystery Box",
		"Chest",
		"miscellaneous/mysterybox.png",
		null,
	],
];

/** The viewer's inventory, best first, with one item that can't be traded. */
export function sampleViewerItems(): TradeItem[] {
	const items = VIEWER_ROWS.map(toItem);
	items.push({
		...toItem([
			"v-medal",
			"Sacred",
			"Season 3 Veteran Medal",
			"Flair",
			"badges/summer_coin.png",
			null,
		]),
		lockReason: "Earned Flair can't be traded.",
		tradable: false,
	});
	return items;
}

export const samplePartnerItems = (): TradeItem[] => PARTNER_ROWS.map(toItem);

export const SAMPLE_VIEWER_BALANCE: TradeBalance = { credits: 4200, gems: 120 };
export const SAMPLE_PARTNER_BALANCE: TradeBalance = { credits: 900, gems: 15 };
