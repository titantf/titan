// Shop items released after the legacy import that are not trading cards
// (card-series.ts). The ensure-released-items job writes each to the catalog,
// but only once the game can deliver it: its function must be in the game
// contract's CONSUMABLE_FUNCTIONS, which ships with the plugin that handles
// it. So the item goes on sale with the game deploy and never before.
import { PINATA_FUNCTION, PINATA_TEXT } from "@hype/contracts/pinata";
import { StoreItemModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { CONSUMABLE_FUNCTIONS } from "@hype/game-contract";

import { BIG_CASH_PACKS, cashPackText } from "./cash-packs";
import { CONJURE_ITEMS } from "./conjure-items";
import { CRUMPKIN_PATCH } from "./crumpkin-item";
import { EXTRA_ITEMS } from "./extra-items";
import { FIELD_ITEMS } from "./field-items";
import { FIREWORKS_SHOW } from "./fireworks-item";
import { LUCK_ITEMS } from "./luck-items";
import { PARTY_ITEMS } from "./party-items";
import { PLAYER_BOSS_ITEMS } from "./player-boss-items";
import { ROYALE_ITEMS } from "./royale-items";
import {
	CHAOS_RTD,
	GRAND_FINALE,
	NECRO_SMASH_ALL,
	SAME_RTD,
} from "./rtd-items";
import { SHOWDOWN } from "./showdown-item";
import { SUMMON_ITEMS } from "./summon-items";
import { TITAN_ITEMS } from "./titan-items";
import { TRICK_ITEMS } from "./trick-items";
import { WORLD_ITEMS } from "./world-items";

export interface ReleasedItemDef {
	description: string;
	function: string;
	/** Titan's own picture, served from apps/web/public. */
	image: string;
	legacyId: number;
	name: string;
	/** Integer cents. */
	price: number;
	quality:
		| "Common"
		| "Corrupted"
		| "Epic"
		| "Exotic"
		| "Iconic"
		| "Legendary"
		| "Mythic"
		| "Rare"
		| "Uncommon";
	type: "Consumable";
}

/** Any released item ensureReleasedItems writes (also the sound items of meme-sounds.ts). */
export type CatalogItemDef = Omit<ReleasedItemDef, "type"> & {
	/** Stays with its player: never given, listed or traded. */
	locked?: boolean;
	/** For Titan+ players only (#1811). */
	plusOnly?: boolean;
	/** Set: written as retired, so no shop sells it until staff restore it. */
	retiredAt?: Date;
	/** Copies the shop sells in all; none means no limit (#1811). */
	shopLimit?: number;
	type: string;
};

/** Legacy id of the Encore Ticket, well clear of the trading card ranges. */
export const ENCORE_TICKET_ID = 3990;

/**
 * Encore Ticket (#928): the user's Round End Music plays at the next round
 * end on the server. Priced with the Entry Ticket.
 */
export const ENCORE_TICKET: ReleasedItemDef = {
	description:
		"Your Round End Music plays at the next round end on this server, win or lose. If another player uses an Encore Ticket before then, theirs takes over and yours is spent. Needs a Round End Music equipped; refused and not spent otherwise.",
	function: "Item_EncoreTicket",
	image: "art/items/encore-ticket.webp",
	legacyId: ENCORE_TICKET_ID,
	name: "Encore Ticket",
	price: 2999,
	quality: "Rare",
	type: "Consumable",
};

/** Consumables batch 1 (#930), legacy ids right after the Encore Ticket. */
export const MAP_BALLOT_ID = 3991;
export const HORSEMANN_EGG_ID = 3992;
export const GOLDEN_KEY_ID = 3993;
export const PARTY_POPPER_ID = 3994;

/** Map Ballot (#1048): priced with the Voting Ticket. */
export const MAP_BALLOT: ReleasedItemDef = {
	description:
		"Pick the next map from this server's map rotation. If another player uses a Map Ballot before the map changes, theirs takes over and yours is spent. Not usable in MvM, Attack on Teufort or Dodgeball.",
	function: "Item_MapBallot",
	image: "art/items/map-ballot.webp",
	legacyId: MAP_BALLOT_ID,
	name: "Map Ballot",
	price: 2999,
	quality: "Rare",
	type: "Consumable",
};

/** Horsemann Egg (#1049): priced with the Merasmus and Monoculus eggs. */
export const HORSEMANN_EGG: ReleasedItemDef = {
	description:
		"Spawns the Horseless Headless Horsemann where you aim. One at a time per server; he leaves after 3 minutes. Needs a map the Horsemann can walk on. Not usable in MvM, Attack on Teufort, Dodgeball or boss modes.",
	function: "Item_HorsemannEgg",
	image: "art/items/horsemann-egg.webp",
	legacyId: HORSEMANN_EGG_ID,
	name: "Horsemann Egg",
	price: 666_600,
	quality: "Exotic",
	type: "Consumable",
};

/** Golden Key (#1050): below the price of a Chest of Wonder. */
export const GOLDEN_KEY: ReleasedItemDef = {
	description:
		"Your next chest rolls twice and you keep the better item. One key can be waiting at a time.",
	function: "Item_GoldenKey",
	image: "art/items/golden-key.webp",
	legacyId: GOLDEN_KEY_ID,
	name: "Golden Key",
	price: 4999,
	quality: "Rare",
	type: "Consumable",
};

/** Party Popper (#1051). */
export const PARTY_POPPER: ReleasedItemDef = {
	description:
		"Confetti and party horns on every kill for the rest of the map, for everyone on the server. Not usable in MvM, Attack on Teufort or Dodgeball.",
	function: "Item_PartyPopper",
	image: "art/items/party-popper.webp",
	legacyId: PARTY_POPPER_ID,
	name: "Party Popper",
	price: 2999,
	quality: "Uncommon",
	type: "Consumable",
};

/** Consumables batch 2 (#930), legacy ids right after the Party Popper. */
export const DEFLATOR_ID = 3995;
export const DUD_NUKE_ID = 3996;
export const WEATHER_MACHINE_ID = 3997;
export const PARTY_PACK_ID = 3998;
export const CONTRACT_BOOSTER_ID = 3999;

/** Deflator (#1062): priced with the Inflatable Head, Hands and Torso. */
export const DEFLATOR: ReleasedItemDef = {
	description:
		"Gives every player on the server a tiny head for 60 seconds. Looks only: hitboxes stay the same. One at a time, then a 10 minute wait on the server; refused and not spent while Big Heads is on. Not usable in MvM, Attack on Teufort or Dodgeball.",
	function: "Item_Deflator",
	image: "art/items/deflator.webp",
	legacyId: DEFLATOR_ID,
	name: "Deflator",
	price: 3999,
	quality: "Rare",
	type: "Consumable",
};

/** Dud Nuke (#1063): a cheaper fake of the Nuke. */
export const DUD_NUKE: ReleasedItemDef = {
	description:
		"Plays the full Nuke warning where you aim, then goes off as confetti and party horns. Nobody takes damage. Shares the Nuke's server cooldown. Not usable in MvM, Attack on Teufort or Dodgeball.",
	function: "Item_DudNuke",
	image: "art/items/dud-nuke.webp",
	legacyId: DUD_NUKE_ID,
	name: "Dud Nuke",
	price: 9999,
	quality: "Epic",
	type: "Consumable",
};

/** Weather Machine (#1064, themes #330): priced with the Party Popper. */
export const WEATHER_MACHINE: ReleasedItemDef = {
	description:
		"Pick the weather of the server for the rest of the map: snow, fog, a storm or an ash haze. Or pick a theme with another sky, light and fog; its sky picture may only show from the next map. One per map; refused and not spent when it cannot be changed. An admin's choice comes first. Players who turned snow and fog off do not see those. Not usable in MvM, Attack on Teufort or Dodgeball.",
	function: "Item_WeatherMachine",
	image: "art/items/weather-machine.webp",
	legacyId: WEATHER_MACHINE_ID,
	name: "Weather Machine",
	price: 2999,
	quality: "Uncommon",
	type: "Consumable",
};

/** Party Pack (#1065): the boost lives on the API (game/economy party-pack.ts). */
export const PARTY_PACK: ReleasedItemDef = {
	description:
		"Everyone on the server earns +20% XP for 30 minutes. One Party Pack per server at a time; refused and not spent while one is running. XP earned on the website is not boosted. Not usable in MvM, Attack on Teufort or Dodgeball.",
	function: "Item_PartyPack",
	image: "art/items/party-pack.webp",
	legacyId: PARTY_PACK_ID,
	name: "Party Pack",
	price: 7999,
	quality: "Epic",
	type: "Consumable",
};

/** Contract Booster (#1066): the boost lives on the API (challenges-contracts). */
export const CONTRACT_BOOSTER: ReleasedItemDef = {
	description:
		"Doubles progress on your active contract for 45 minutes, never past the goal. Needs an active contract; does not work on workshop contracts. Refused and not spent while a booster is already running. Not usable in MvM, Attack on Teufort or Dodgeball.",
	function: "Item_ContractBooster",
	image: "art/items/contract-booster.webp",
	legacyId: CONTRACT_BOOSTER_ID,
	name: "Contract Booster",
	price: 3999,
	quality: "Rare",
	type: "Consumable",
};

/** Consumables batch 3 (#935), legacy ids right after the Contract Booster. */
export const MEDAL_SHOWER_ID = 4000;
export const PINATA_ID = 4001;
export const CHAT_MEGAPHONE_ID = 4002;
export const HOT_POTATO_ID = 4003;

/**
 * Medal Shower (#935): ordinary floor XP badges, so every pickup is an
 * `economy.loot` xpBadge under the normal hourly cap. Priced with the Deflator.
 */
export const MEDAL_SHOWER: ReleasedItemDef = {
	description:
		"Showers 10 XP badges on the ground around you. Anyone can grab them, you included. Each badge counts toward the normal hourly XP badge limit. Not usable in MvM, Attack on Teufort or Dodgeball.",
	function: "Item_MedalShower",
	image: "art/items/medal-shower.webp",
	legacyId: MEDAL_SHOWER_ID,
	name: "Medal Shower",
	price: 3999,
	quality: "Rare",
	type: "Consumable",
};

/** Piñata (#935): a fixed total for everyone nearby (#1770), priced with the Party Pack. */
export const PINATA: ReleasedItemDef = {
	description: PINATA_TEXT,
	function: PINATA_FUNCTION,
	image: "art/items/pinata.webp",
	legacyId: PINATA_ID,
	name: "Piñata",
	price: 7999,
	quality: "Epic",
	type: "Consumable",
};

/** Chat Megaphone (#935): one message, priced with the Party Popper. */
export const CHAT_MEGAPHONE: ReleasedItemDef = {
	description:
		"Your next chat message shows up in the middle of everyone's screen. It goes through the normal chat filter first. Not usable in MvM, Attack on Teufort or Dodgeball.",
	function: "Item_ChatMegaphone",
	image: "art/items/chat-megaphone.webp",
	legacyId: CHAT_MEGAPHONE_ID,
	name: "Chat Megaphone",
	price: 2999,
	quality: "Uncommon",
	type: "Consumable",
};

/** Hot Potato (#935): looks and sounds only, priced with the Deflator. */
export const HOT_POTATO: ReleasedItemDef = {
	description:
		"Puts a ticking potato on a random player. Hit someone to pass it on. Whoever holds it after 30 seconds goes off in a blast of confetti. Nobody takes damage. Not usable in MvM, Attack on Teufort or Dodgeball.",
	function: "Item_HotPotato",
	image: "art/items/hot-potato.webp",
	legacyId: HOT_POTATO_ID,
	name: "Hot Potato",
	price: 3999,
	quality: "Rare",
	type: "Consumable",
};

/**
 * MvM-only consumables, legacy ids right after the Hot Potato. Their ids and
 * functions are mirrored in @hype/contracts item-modes (MVM_ONLY_ITEMS) for the
 * shop's "MvM only" note; released-items.test.ts keeps the two in step.
 */
export const MVM_CASH_PACK_ID = 4004;
export const MVM_TOUR_TICKET_ID = 4005;

/**
 * MvM Cash Pack (#1074): credits at once, a share of the previous wave's cash
 * (titan_cashpack_* convars). Refunded when they cannot be given. Priced with
 * the Chat Megaphone. The bigger sizes (#1437) are in cash-packs.ts.
 */
export const MVM_CASH_PACK: ReleasedItemDef = {
	description: cashPackText("a quarter of", 500),
	function: "Item_MvMCashPack",
	image: "art/items/mvm-cash-pack.webp",
	legacyId: MVM_CASH_PACK_ID,
	name: "MvM Cash Pack",
	price: 2999,
	quality: "Uncommon",
	type: "Consumable",
};

/**
 * MvM Tour Ticket (#295): armed for the mission, spent only when the mission is
 * won. The chest named in the text is TOUR_TICKET_BONUS (the test keeps them
 * in step). Priced with the Contract Booster.
 */
export const MVM_TOUR_TICKET: ReleasedItemDef = {
	description:
		"MvM only. Arm it during a mission while you are on the players' team: RED, or BLU after a side vote on Attack on Teufort. If your team completes the mission while you are still on that team, the ticket is used and you get a Rare Chest. A lost or restarted mission, a map change or leaving the server keeps the ticket. One armed ticket at a time.",
	function: "Item_MvMTourTicket",
	image: "art/items/mvm-tour-ticket.webp",
	legacyId: MVM_TOUR_TICKET_ID,
	name: "MvM Tour Ticket",
	price: 3999,
	quality: "Rare",
	type: "Consumable",
};

/** Giftapult (#276, #1351), after the MvM items' ids; priced with the Medal Shower. */
export const GIFTAPULT_ID = 4009;

/** Giftapult: fires one chest at a random other player (store/giftapult.ts). */
export const GIFTAPULT: ReleasedItemDef = {
	description:
		"Fires a gift at a random other player on your server: they get a chest from the Stack of Chests roll, marked as your gift. Never you and never a bot. Refused and not spent when nobody else here can receive it. Not usable in MvM, Attack on Teufort, Dodgeball or other special modes.",
	function: "Item_Giftapult",
	image: "art/items/giftapult.webp",
	legacyId: GIFTAPULT_ID,
	name: "Giftapult",
	price: 3999,
	quality: "Rare",
	type: "Consumable",
};

/**
 * Legend Eggs (#1075), legacy ids 4010-4016 for Legend I-VII. The legends'
 * names live in the roster (admin data), so the items carry the slot only.
 * Priced with the Horsemann Egg.
 */
export const LEGEND_EGG_FIRST_ID = 4010;

const legendEgg = (numeral: string, slot: number): ReleasedItemDef => ({
	description: `Hatches Legend ${numeral} of Defeat the 7 Legends (the Legends page shows who it is) where you aim, at any time: beaten or not, during the event or after it. Just for fun: damage to it does not count toward the shared legend health, and it drops no items. In MvM the nearest robot becomes the giant legend, during a wave only; on normal servers it joins as a neutral legend that fights both teams. It stays until it is destroyed or its time is up. Only a few legends fit on a server at once, and your next egg has a 10 minute wait; refused and not spent otherwise. Not usable in Dodgeball or boss modes.`,
	function: `Item_LegendEgg${slot}`,
	image: `art/items/legend-egg-${slot}.webp`,
	legacyId: LEGEND_EGG_FIRST_ID + slot - 1,
	name: `Legend Egg ${numeral}`,
	price: 666_600,
	quality: "Exotic",
	type: "Consumable",
});

export const LEGEND_EGG_ITEMS: ReleasedItemDef[] = [
	legendEgg("I", 1),
	legendEgg("II", 2),
	legendEgg("III", 3),
	legendEgg("IV", 4),
	legendEgg("V", 5),
	legendEgg("VI", 6),
	legendEgg("VII", 7),
];

/**
 * Consumables batch 4 (#271, #1340): Change Class and Random Teleport take the
 * legacy ids left free after the MvM items, Giant Yourself comes after the
 * Legend Eggs. The server-wide RTD items of this batch are in rtd-items.ts.
 */
export const CHANGE_CLASS_ID = 4006;
export const RANDOM_TELEPORT_ID = 4007;
export const GIANT_YOURSELF_ID = 4019;

/** Change Class (#271): mainly for MvM, a new class mid-wave without the respawn wait. */
export const CHANGE_CLASS: ReleasedItemDef = {
	description:
		"Switch class on the spot, mid-round or mid-wave, without dying: pick the class from a menu and you respawn right where you stand, facing the same way, with the same share of health. MvM handles your upgrades as with any class change. Refused and not spent while dead. Normal servers and MvM; not usable in Dodgeball, boss modes, Prop Hunt, Deathrun, Slender Fortress or modes that pick your class (Gun Game, Class Wars, Randomizer, TF2 Ware). In MvM on RED only.",
	function: "Item_ChangeClass",
	image: "art/items/change-class.webp",
	legacyId: CHANGE_CLASS_ID,
	name: "Change Class",
	price: 3999,
	quality: "Rare",
	type: "Consumable",
};

/** Random Teleport (#1340): next to a random teammate or enemy outside the spawn rooms. */
export const RANDOM_TELEPORT: ReleasedItemDef = {
	description:
		"Teleports you next to a random living player, teammate or enemy, never one standing in a spawn room. You land in a free spot beside them, facing them. Refunded when nobody has room around them. Not during setup time. Normal servers and MvM; not usable in Dodgeball, boss modes, Prop Hunt, Deathrun or Slender Fortress.",
	function: "Item_RandomTeleport",
	image: "art/items/random-teleport.webp",
	legacyId: RANDOM_TELEPORT_ID,
	name: "Random Teleport",
	price: 2999,
	quality: "Uncommon",
	type: "Consumable",
};

/** Giant Yourself (#1340): "Titanic" of the Titan+ body size menu, for a minute. */
export const GIANT_YOURSELF: ReleasedItemDef = {
	description:
		"You grow to twice your size for 60 seconds, like Titanic in the Titan+ body size menu. Your health stays the same; it ends early when you die. Needs room to grow; refused and not spent when you are already another size. Normal servers and MvM; not usable in Dodgeball, boss modes, Prop Hunt, Deathrun or Slender Fortress.",
	function: "Item_GiantYourself",
	image: "art/items/giant-yourself.webp",
	legacyId: GIANT_YOURSELF_ID,
	name: "Giant Yourself",
	price: 7999,
	quality: "Epic",
	type: "Consumable",
};

export const RELEASED_ITEMS: ReleasedItemDef[] = [
	...LUCK_ITEMS,
	...WORLD_ITEMS,
	...ROYALE_ITEMS,
	SHOWDOWN,
	...SUMMON_ITEMS,
	...TITAN_ITEMS,
	ENCORE_TICKET,
	MAP_BALLOT,
	HORSEMANN_EGG,
	GOLDEN_KEY,
	PARTY_POPPER,
	...FIELD_ITEMS,
	...CONJURE_ITEMS,
	...EXTRA_ITEMS,
	...TRICK_ITEMS,
	DEFLATOR,
	DUD_NUKE,
	WEATHER_MACHINE,
	PARTY_PACK,
	CONTRACT_BOOSTER,
	MEDAL_SHOWER,
	PINATA,
	CHAT_MEGAPHONE,
	HOT_POTATO,
	MVM_CASH_PACK,
	MVM_TOUR_TICKET,
	...LEGEND_EGG_ITEMS,
	CHANGE_CLASS,
	RANDOM_TELEPORT,
	CHAOS_RTD,
	SAME_RTD,
	NECRO_SMASH_ALL,
	GIANT_YOURSELF,
	GRAND_FINALE,
	FIREWORKS_SHOW,
	CRUMPKIN_PATCH,
	GIFTAPULT,
	...BIG_CASH_PACKS,
	...PLAYER_BOSS_ITEMS,
	...PARTY_ITEMS,
];

/** Items whose function the game already handles. */
export const deliverableItems = (
	items: readonly ReleasedItemDef[] = RELEASED_ITEMS,
	functions: readonly string[] = CONSUMABLE_FUNCTIONS
): ReleasedItemDef[] => items.filter((i) => functions.includes(i.function));

/**
 * Adds missing deliverable items; existing ones keep their staff edits. Safe on
 * several API instances: the unique legacy id. Returns how many were added.
 */
export async function ensureReleasedItems(
	items: readonly CatalogItemDef[] = deliverableItems()
): Promise<number> {
	if (items.length === 0) {
		return 0;
	}
	const have = new Set(
		(
			await StoreItemModel.find(
				{ legacyId: { $in: items.map((i) => i.legacyId) } },
				{ legacyId: 1 }
			).lean()
		).map((d) => d.legacyId)
	);
	let added = 0;
	for (const { locked = false, ...item } of items.filter(
		(i) => !have.has(i.legacyId)
	)) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: a handful of inserts, each may lose a race on its own
			await StoreItemModel.create({
				...item,
				isGiftable: !locked,
				isMarketable: !locked,
				isTradable: !locked,
				maxLevel: 100,
				minLevel: 1,
			});
			added += 1;
		} catch (err) {
			if (!isDuplicateKeyError(err)) {
				throw err;
			}
		}
	}
	return added;
}
