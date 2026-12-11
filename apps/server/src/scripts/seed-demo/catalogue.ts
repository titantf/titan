// Demo store catalogue: images are real legacy asset paths (served at
// /assets/*), plus trading card series 1. Deterministic by design.
import { CHEAT_CODE_FUNCTION_PREFIX, CHEAT_CODES } from "@hype/game-contract";

export interface DemoItem {
	description: string;
	featured?: boolean;
	function?: string;
	image: string;
	/** Legacy item id, for items the services look up by it. */
	legacyId?: number;
	marketable?: boolean;
	name: string;
	/** Credits in cents. */
	price: number;
	quality: string;
	sale?: number;
	tradable?: boolean;
	type: string;
}

const VOWEL_RE = /^[AEIOU]/u;

/** Trading card series 1 "The Nine" (CARD_SERIES: legacy ids 3201–3209). */
export const CARD_FIRST_LEGACY_ID = 3201;
const CARD_NAMES = [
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
const CARD_QUALITIES = [
	"Common",
	"Common",
	"Uncommon",
	"Uncommon",
	"Rare",
	"Rare",
	"Epic",
	"Epic",
	"Legendary",
] as const;
export const CARD_COUNT = CARD_NAMES.length;
const T = "images/items/trails";
const M = "images/items/miscellaneous";

export const DEMO_ITEMS: DemoItem[] = [
	// Trails
	["Fire Trail", "Trail", "Rare", `${T}/fire.png`, 450],
	["Kaleidoscope Trail", "Trail", "Epic", `${T}/kaleidoscope.png`, 900],
	["Okami Trail", "Trail", "Legendary", `${T}/okami.png`, 1800],
	["Kirby Trail", "Trail", "Uncommon", `${T}/kirby.png`, 250],
	["Battlefield Trail", "Trail", "Common", `${T}/battlefield.png`, 120],
	["Forever Alone Trail", "Trail", "Mythic", `${T}/foreveralone.png`, 3200],
	["Devil Smiley Trail", "Trail", "Rare", `${T}/devil_smiley.png`, 500],
	["Wonder Trail", "Trail", "Sacred", `${T}/wonder_woman.png`, 5400],
	// Reactions / sounds
	["Battle Cry", "Battle Call", "Common", "images/items/battle_cry.png", 150],
	[
		"Death Rattle",
		"Death Cry",
		"Uncommon",
		"images/items/death_sound.png",
		200,
	],
	["Medic!", "Medic Cry", "Common", "images/items/medic_call.png", 90],
	[
		"Ubercharge Sparks",
		"Ubercharge Reaction",
		"Epic",
		"images/items/ubercharge_effect.png",
		1100,
	],
	[
		"Ubercharge Storm",
		"Ubercharge Reaction",
		"Legendary",
		"images/items/ubercharge_effect_2.png",
		2100,
	],
	[
		"Taunt Confetti",
		"Taunt Reaction",
		"Rare",
		"images/items/taunt_effect.png",
		600,
	],
	[
		"Taunt Lightning",
		"Taunt Reaction",
		"Mythic",
		"images/items/taunt_effect_3.png",
		2900,
	],
	[
		"Respawn Halo",
		"Charge Reaction",
		"Epic",
		"images/items/respawn_effect.png",
		950,
	],
	[
		"Dispenser Jukebox",
		"Dispenser Theme",
		"Rare",
		"images/items/dispenser_music.png",
		700,
	],
	["REM Glitch", "REM", "Exotic", "images/items/rem.png", 4500],
	// Tags & dyes
	["Name Tag", "Name Tag", "Common", "images/items/name_tag.png", 300],
	["Name Paint", "Name Dye", "Uncommon", "images/items/name_paint.png", 350],
	["Chat Paint", "Chat Dye", "Uncommon", "images/items/chat_paint.png", 350],
	// Consumables / misc
	["Sandvich", "Consumable", "Common", "images/items/sandvich.png", 50],
	["Bottle o' Bonk", "Consumable", "Common", "images/items/bottle.png", 60],
	["Meat Chunk", "Consumable", "Uncommon", "images/items/meat.png", 80],
	["Spellbook", "Passive", "Epic", "images/items/spellbook.png", 1300],
	["Skull Charm", "Passive", "Rare", "images/items/skull.png", 650],
	["Lost Soul", "Passive", "Lost", "images/items/soul.png", 9900],
	[
		"Glitched Orb",
		"Miscellaneous",
		"Corrupted",
		"images/items/glitched.png",
		7700,
	],
	["Earbuds", "Miscellaneous", "Legendary", `${M}/earbuds.png`, 2500],
	[
		"Backpack Expander",
		"Miscellaneous",
		"Rare",
		`${M}/backpack_expander.png`,
		800,
		"Item_BackpackExpander",
	],
	["Strangifier", "Miscellaneous", "Epic", `${M}/strangifier.png`, 1500],
	[
		"Refund Ticket",
		"Miscellaneous",
		"Uncommon",
		`${M}/refund_ticket.png`,
		400,
		"Item_Refund",
	],
	["Raid Pass", "Miscellaneous", "Rare", `${M}/raid_pass.png`, 750],
	// Chests (open via /casino/chests). The legacy ids are the level-up chests
	// (CHEST_ITEM_IDS: Common 870, Uncommon 2515, Rare 2516, Epic 2517,
	// Legendary 2518 — services/game/economy/levelup.ts).
	["Supply Chest", "Chest", "Common", `${M}/chest.png`, 250, "Chest", 870],
	["Sturdy Chest", "Chest", "Uncommon", `${M}/chest.png`, 0, "Chest", 2515],
	[
		"Special Chest",
		"Chest",
		"Rare",
		`${M}/chest_special.png`,
		900,
		"Chest",
		2516,
	],
	[
		"Halloween Chest",
		"Chest",
		"Epic",
		`${M}/chest_halloween.png`,
		1200,
		"Chest",
		2517,
	],
	// Gift cards / Titan+ passes / EXP packs (sold through their own pages)
	[
		"$5 Gift Card",
		"Miscellaneous",
		"Common",
		"images/items/giftcards.png",
		500,
		"Item_Gift5",
	],
	[
		"$10 Gift Card",
		"Miscellaneous",
		"Uncommon",
		"images/items/giftcards.png",
		1000,
		"Item_Gift10",
	],
	[
		"Titan+ Access Pass (1 month)",
		"Miscellaneous",
		"Legendary",
		"images/items/titanplus_accesspass.png",
		1500,
		"Item_GiftPlus",
	],
	[
		"EXP Pack (Small)",
		"Miscellaneous",
		"Common",
		"images/items/xp.png",
		300,
		"Item_EXPPack1000",
	],
	[
		"EXP Pack (Large)",
		"Miscellaneous",
		"Rare",
		"images/items/xp2.png",
		1200,
		"Item_EXPPack5000",
	],
	// Free / not in the shop (drops, collection-only)
	[
		"Haunted Gift",
		"Miscellaneous",
		"Sacred",
		"images/items/haunted_gift.png",
		0,
	],
	["Green Orb", "Passive", "Uncommon", "images/items/greenorb.png", 0],
	["Purple Orb", "Passive", "Rare", "images/items/purpleorb.png", 0],
	["Gib Bucket", "Trash", "Common", "images/items/gib_bucket.png", 0],
	// Items the services look up by legacy id (VOTING_TICKET_LEGACY_ITEM_ID,
	// COMMUNITY_CHALLENGE_REWARD_ITEM_LEGACY_ID = the Legendary level-up chest,
	// BIRTHDAY_MYSTERY_BOX_ID, MYSTERY_BUNDLE, CARD_SERIES).
	[
		"Voting Ticket",
		"Miscellaneous",
		"Common",
		"images/items/limited.png",
		100,
		"",
		3698,
	],
	[
		"Legendary Chest",
		"Chest",
		"Legendary",
		`${M}/chest_special.png`,
		0,
		"Chest",
		2518,
	],
	["Mystery Box", "Chest", "Epic", `${M}/mysterybox.png`, 0, "Chest", 2839],
	[
		"Stuffed Stocking",
		"Miscellaneous",
		"Uncommon",
		`${M}/gift_stuffed_stocking.png`,
		0,
		"",
		2330,
	],
	[
		"Festive Gift",
		"Miscellaneous",
		"Uncommon",
		`${M}/mystery_gift.png`,
		0,
		"",
		2331,
	],
	[
		"Festive Mystery Bundle",
		"Miscellaneous",
		"Rare",
		"images/items/mystery_box.png",
		0,
		"Item_Mystery",
	],
	...CARD_NAMES.map((name, i) => [
		`${name} Card`,
		"Trading Card",
		CARD_QUALITIES[i] as string,
		// The old site's own card art (assets/images/tradingcards/series1).
		`images/tradingcards/series1/${name.toLowerCase()}.png`,
		0,
		"",
		CARD_FIRST_LEGACY_ID + i,
	]),
	// Cheat codes (gems, sold on /gems; used in game). Personal 40 gems,
	// shared 100 gems: 2 and 5 hours of play at 1 gem per 3 minutes. Kept
	// last so the featured / sale pattern of the rows above does not move.
	...CHEAT_CODES.map((c) => [
		`Cheat Code: ${c.name}`,
		"Miscellaneous",
		c.kind === "shared" ? "Epic" : "Rare",
		"images/items/random.png",
		c.kind === "shared" ? 100 : 40,
		`${CHEAT_CODE_FUNCTION_PREFIX}${c.key}`,
	]),
].map(([name, type, quality, image, price, fn, legacyId], i) => ({
	description: `${name} — ${VOWEL_RE.test(String(quality)) ? "an" : "a"} ${String(quality).toLowerCase()} ${String(type).toLowerCase()} from the titan.tf demo catalogue.`,
	featured: i % 9 === 0,
	function: (fn as string | undefined) ?? "",
	image: image as string,
	legacyId: legacyId as number | undefined,
	marketable: (price as number) > 0 && !fn,
	name: name as string,
	price: price as number,
	quality: quality as string,
	sale: i % 7 === 3 ? 0.25 : 0,
	tradable: !fn,
	type: type as string,
}));
