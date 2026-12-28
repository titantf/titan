// What the text of an item says about MvM and Slender Fortress: the shared
// explanation of its type (@hype/contracts/item-schema) with one more line when
// the game refuses the item there, or shows and plays nothing. The description
// of an item often names some modes already, so a line only adds what is
// missing. The rules are the game's own (titan-consumables/slots_rules.sp and
// the plugins of the worn types); item-mode-lines.test.ts reads them there.
// Only here on the server, so no page loads this list.
import { itemTypeExplanation } from "@hype/contracts/item-schema";
import type { ConsumableFunction } from "@hype/game-contract";

export type ConsumableModeRule =
	| "ghost"
	| "mvm"
	| "neither"
	| "none"
	| "own"
	| "round"
	| "size"
	| "warp"
	| "wave";

/** Every consumable that has a line, by where the game lets a player use it. */
export const CONSUMABLE_MODE_RULES: Readonly<
	Record<ConsumableModeRule, readonly ConsumableFunction[]>
> = {
	/** MvM and Slender Fortress, but not for a Slender ghost. */
	ghost: [
		"Item_Anomaly",
		"Item_BeastSoul",
		"Item_EternalMidnight",
		"Item_GlowingDust",
		"Item_MagicCircle",
		"Item_PandorasCamp",
	],
	mvm: ["Item_AbyssBreak"],
	/** Not in MvM and not in Slender Fortress. */
	neither: [
		"Item_BeHorsemann",
		"Item_BeLegend1",
		"Item_BeLegend2",
		"Item_BeLegend3",
		"Item_BeLegend4",
		"Item_BeLegend5",
		"Item_BeLegend6",
		"Item_BeLegend7",
		"Item_BeMerasmus",
		"Item_BeSaxtonHale",
		"Item_BotSpawner",
		"Item_BountyBalloon",
		"Item_BuddyBond",
		"Item_CallOfSentry",
		"Item_CashMagnet",
		"Item_ChatMegaphone",
		"Item_CongaLine",
		"Item_ContractBooster",
		"Item_CrumpkinPatch",
		"Item_Deflator",
		"Item_DuckRain",
		"Item_DudNuke",
		"Item_FireworksFinale",
		"Item_Giftapult",
		"Item_HauntTicket",
		"Item_HorsemannEgg",
		"Item_HotPotato",
		"Item_KillFeedGlow",
		"Item_LootRadar",
		"Item_MapBallot",
		"Item_MedalShower",
		"Item_MiniMonoculus",
		"Item_MoonBoots",
		"Item_PartyPack",
		"Item_PartyPopper",
		"Item_Pinata",
		"Item_RiseFromTheDead",
		"Item_RoyalDelivery",
		"Item_Showdown",
		"Item_SimonSays",
		"Item_SpellCaller",
		"Item_SpinTheWheel",
		"Item_TeamCriticals",
		"Item_ThanosSnap",
		"Item_TriviaBlitz",
		"Item_WeatherMachine",
	],
	/** No live server can use them (#3539), which their descriptions say. */
	none: ["Item_JuggernautDisc", "Item_SSfSS"],
	/** One other mode only, which their descriptions say. */
	own: [
		"Item_DrTrager",
		"Item_EntryTicket",
		"Item_EscapeTicket",
		"Item_QueueCutter",
		"Item_Slender_SpecialRound",
	],
	/** Every mode that has what the item needs. */
	round: [
		"Item_BasketOfEggs",
		"Item_EncoreTicket",
		"Item_GoldenKey",
		"Item_KickYourself",
		"Item_LuckyRTD",
		"Item_PocketRTD",
		"Item_QuestAlter",
		"Item_Saxxy",
		"Item_StackOfChests",
		"Item_TheDesigner",
	],
	/** MvM too, in Slender Fortress only for who waits: the round undoes a size. */
	size: ["Item_InflatableHands", "Item_InflatableHead", "Item_InflatableTorso"],
	warp: ["Item_SpaceWarp"],
	/** MvM too, but not Slender Fortress. */
	wave: [
		"Item_AirDive",
		"Item_Armageddon",
		"Item_BlackHole",
		"Item_ChainLightning",
		"Item_ChangeClass",
		"Item_ChaosRTD",
		"Item_EmoteEnlarger",
		"Item_GiantYourself",
		"Item_GrandFinale",
		"Item_GraveSurprise",
		"Item_Launchpad",
		"Item_LegendEgg1",
		"Item_LegendEgg2",
		"Item_LegendEgg3",
		"Item_LegendEgg4",
		"Item_LegendEgg5",
		"Item_LegendEgg6",
		"Item_LegendEgg7",
		"Item_MegaHulk",
		"Item_MerasmusEgg",
		"Item_MeteorShower",
		"Item_Mirror",
		"Item_MonoculusEgg",
		"Item_NecroSmashAll",
		"Item_Nuke",
		"Item_RandomTeleport",
		"Item_Reanimate",
		"Item_RoyalTitan",
		"Item_RoyaleEmote",
		"Item_RoyaleEmoteMythic",
		"Item_SameRTD",
		"Item_SaxtonHaleEgg",
		"Item_Shield",
		"Item_SkeletonHordeEgg",
		"Item_StruckByLightning",
		"Item_TimeController",
		"Item_ZombieHordeEgg",
	],
};

const RULE_OF = new Map<string, ConsumableModeRule>(
	(Object.keys(CONSUMABLE_MODE_RULES) as ConsumableModeRule[]).flatMap((rule) =>
		CONSUMABLE_MODE_RULES[rule].map((fn) => [fn, rule] as const)
	)
);

/** Worn types that show or play nothing in a mode. */
export const TYPE_MODE_LINES: Readonly<Record<string, string>> = {
	"Building Title": "Not shown in Slender Fortress.",
	"Gravestone Message": "No gravestone in Slender Fortress.",
	"Pet Title": "Not shown in Slender Fortress.",
	"Round Music": "It does not play in Slender Fortress.",
	"Round Start Music": "It does not play in MvM or Slender Fortress.",
	Weapon:
		"Off in Slender Fortress and other modes that have their own weapons.",
};

/** A type without a shared text of its own, whose words are only needed here. */
export const TITLE_EXPLANATION =
	"Equip it to show it above your head in game, except in Slender Fortress, where it would give you away.";

/** Instead of how to use it, for a consumable no live server can use. */
export const UNUSABLE_EXPLANATION =
	"A consumable you can keep, but not use for now.";

const NAMES_MVM = /MvM/u;
const NAMES_SLENDER = /Slender/u;
const NAMES_WAVE = /\bwaves?\b/iu;

const EVERY_ROUND = "Only usable while a round runs, in MvM during a wave.";

function consumableLine(rule: ConsumableModeRule, description: string): string {
	const slender = NAMES_SLENDER.test(description)
		? ""
		: "Not usable in Slender Fortress.";
	switch (rule) {
		case "neither":
			return slender && !NAMES_MVM.test(description)
				? "Not usable in MvM or Slender Fortress."
				: slender;
		case "wave":
			return [
				NAMES_WAVE.test(description) ? "" : "In MvM only usable during a wave.",
				slender,
			]
				.filter(Boolean)
				.join(" ");
		case "mvm":
			return "Only usable in MvM, during a wave.";
		case "own":
			return "Only usable while a round runs.";
		case "ghost":
			return `${EVERY_ROUND} Not usable as a ghost in Slender Fortress.`;
		case "size":
			return `${EVERY_ROUND} In Slender Fortress only while you wait for the next round, not as a ghost.`;
		case "warp":
			return `${EVERY_ROUND} In Slender Fortress not as a ghost or proxy, or once you escaped.`;
		default:
			return EVERY_ROUND;
	}
}

/** The explanation of an item's type, with what MvM and Slender Fortress change. */
export function itemExplanation(item: {
	description?: string | null;
	function?: string | null;
	type?: string | null;
}): string | null {
	const type = (item.type ?? "").trim();
	if (type === "Player Title") {
		return TITLE_EXPLANATION;
	}
	const text = itemTypeExplanation(item.type, item.function);
	if (text === null) {
		return null;
	}
	const rule = RULE_OF.get(item.function ?? "");
	if (rule === "none") {
		return UNUSABLE_EXPLANATION;
	}
	const worn = Object.hasOwn(TYPE_MODE_LINES, type)
		? TYPE_MODE_LINES[type]
		: "";
	const line = rule ? consumableLine(rule, item.description ?? "") : worn;
	return line ? `${text} ${line}` : text;
}
