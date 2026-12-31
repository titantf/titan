// Saxton Hale Egg (#288) and Bot Spawner (#283): in-game effects of
// titan-consumables (saxton.sp and botspawner.sp), refunded when the bots cannot
// come. The numbers in the texts are the constants of those files.
import type { ReleasedItemDef } from "./released-items";

export const BOT_SPAWNER_ID = 4979;
export const SAXTON_HALE_EGG_ID = 4989;

/** Bot Spawner (#283), help for one team at the Epic price. */
export const BOT_SPAWNER: ReleasedItemDef = {
	description:
		"Calls 3 bots to your team for 3 minutes. They leave early at the end of the round, when you leave or change teams, and one by one when players need their slots. If no bot can join, you get the item back. One use every 5 minutes on each server. Needs 5 free slots and a payload, control point, king of the hill or capture the flag map that bots can play. Not in boss modes, MvM, Attack on Teufort or Dodgeball; refused and not spent there, while a Legend or other bots of a Bot Spawner are here, while no round is running, while you are dead or while those 5 minutes run.",
	function: "Item_BotSpawner",
	image: "art/items/bot-spawner.webp",
	legacyId: BOT_SPAWNER_ID,
	name: "Bot Spawner",
	price: 7999,
	quality: "Epic",
	type: "Consumable",
};

/** Saxton Hale Egg (#288), priced with the other boss eggs. */
export const SAXTON_HALE_EGG: ReleasedItemDef = {
	description:
		"Calls Saxton Hale to the map for up to 3 minutes. He fights both teams with his bare fists, and every player on the server gives him more health. In MvM he takes the place of a robot of the wave and fights for the robots, so use it during a wave. Damage you deal to him counts for boss damage contracts. If he cannot come or has to leave at once, you get the egg back. One every 5 minutes on each server. Outside MvM it needs 3 free slots, no Legend on the map and a payload, control point, king of the hill or capture the flag map that bots can play. Not in boss modes or Dodgeball; refused and not spent there, while another Saxton Hale is here, while no round or wave is running, while you are dead or while those 5 minutes run.",
	function: "Item_SaxtonHaleEgg",
	image: "art/items/saxton-hale-egg.webp",
	legacyId: SAXTON_HALE_EGG_ID,
	name: "Saxton Hale Egg",
	price: 666_600,
	quality: "Exotic",
	type: "Consumable",
};

export const SUMMON_ITEMS: readonly ReleasedItemDef[] = [
	BOT_SPAWNER,
	SAXTON_HALE_EGG,
];
