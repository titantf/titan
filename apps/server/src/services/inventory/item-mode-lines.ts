// What the text of an item says about MvM, Slender Fortress and the other modes
// that refuse it (REFUSING_MODES): the shared
// explanation of its type (@hype/contracts/item-schema) with one more line when
// the game refuses the item there, or shows and plays nothing. The description
// of an item often names some modes already, so a line only adds what is
// missing. The rules are the game's own (titan-consumables/slots_rules.sp and
// the plugins of the worn types); item-mode-lines.test.ts reads them there.
// Only here on the server, so no page loads this list.
import { itemTypeExplanation } from "@hype/contracts/item-schema";
import {
	CONSUMABLE_FUNCTIONS,
	type ConsumableFunction,
} from "@hype/game-contract";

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
	/** Not in MvM and not in the special modes. */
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
		"Item_EncoreTicket",
		"Item_KickYourself",
		"Item_LuckyRTD",
		"Item_PocketRTD",
		"Item_Saxxy",
		"Item_TheDesigner",
	],
	/** MvM too, in Slender Fortress only for who waits: the round undoes a size. */
	size: ["Item_InflatableHands", "Item_InflatableHead", "Item_InflatableTorso"],
	warp: ["Item_SpaceWarp"],
	/** MvM too, but not the special modes. */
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
const NAMES_WAVE = /\bwaves?\b/iu;

const EVERY_ROUND = "Only usable while a round runs, in MvM during a wave.";

/** They need a normal mode; the Reanimator only needs a round that runs. */
const needsNormalMode = (rule: ConsumableModeRule | undefined, fn: string) =>
	(rule === "neither" || rule === "wave") && fn !== "Item_Reanimate";

/** The two RTD items for one player: not in boss modes or Dodgeball. */
const RTD_FOR_ONE = /^Item_(?:Lucky|Pocket)RTD$/u;

/** They need a normal mode, and Dodgeball is one for them. */
const IN_DODGEBALL =
	/^Item_(?:Nuke|Armageddon|(?:Merasmus|Monoculus|SkeletonHorde)Egg|ThanosSnap|EmoteEnlarger|RoyaleEmote(?:Mythic)?)$/u;

/** playerboss.sp */
const PLAYER_BOSS = /^Item_Be(?:Horsemann|Legend\d|Merasmus|SaxtonHale)$/u;

/** bowling_pure.sp: they would knock down the pins. */
const HURTS_PINS =
	/^Item_(?:Nuke|Armageddon|ThanosSnap|NecroSmashAll|BlackHole|ChainLightning|MeteorShower|SpellCaller|CallOfSentry|MiniMonoculus|GraveSurprise|BotSpawner|(?:Monoculus|Merasmus|Horsemann|SaxtonHale|SkeletonHorde|ZombieHorde)Egg|LegendEgg\d)$/u;

/** respawn_pure.sp: who respawns changes side. */
const RESPAWNS = /^Item_(?:Reanimate|SpaceWarp|ChangeClass|RiseFromTheDead)$/u;

/** A mode, how a description names it, and the items it refuses. */
const REFUSING_MODES: readonly (readonly [
	string,
	RegExp,
	(rule: ConsumableModeRule | undefined, fn: string) => boolean,
])[] = [
	[
		"boss modes",
		/boss modes/iu,
		(rule, fn) => needsNormalMode(rule, fn) || RTD_FOR_ONE.test(fn),
	],
	[
		"Dodgeball",
		/Dodgeball/u,
		(rule, fn) =>
			(needsNormalMode(rule, fn) && !IN_DODGEBALL.test(fn)) ||
			RTD_FOR_ONE.test(fn),
	],
	// Its rounds never count as running (Gamemode_HasNoRounds).
	["Prop Hunt", /Prop Hunt/u, (rule) => rule !== undefined],
	[
		"Deathrun",
		/Deathrun/u,
		(rule, fn) => needsNormalMode(rule, fn) || RTD_FOR_ONE.test(fn),
	],
	[
		"Slender Fortress",
		/Slender/u,
		(rule) => rule === "neither" || rule === "wave",
	],
	["Class Wars", /Class Wars/u, (_, fn) => PLAYER_BOSS.test(fn)],
	["WarioWare", /WarioWare/u, (_, fn) => fn === "Item_ChangeClass"],
	[
		"Bowling",
		/Bowling/u,
		(_, fn) => HURTS_PINS.test(fn) || PLAYER_BOSS.test(fn),
	],
	[
		"Super Zombie Fortress",
		/Super Zombie Fortress/u,
		(_, fn) => RESPAWNS.test(fn),
	],
	["Jailbreak", /Jailbreak/u, () => true],
];

/** Every other consumable of the game but the MvM ones: no round needed. */
const ANY_TIME: ReadonlySet<string> = new Set(
	CONSUMABLE_FUNCTIONS.filter(
		(fn) => !(RULE_OF.has(fn) || fn.startsWith("Item_MvM"))
	)
);

/** "Not usable in A, B or C.", nothing for no modes. */
function notUsableIn(modes: readonly string[]): string {
	const list = [modes.slice(0, -1).join(", "), ...modes.slice(-1)]
		.filter(Boolean)
		.join(" or ");
	return list && `Not usable in ${list}.`;
}

function consumableLine(
	rule: ConsumableModeRule | undefined,
	fn: string,
	description: string
): string {
	const refusing = REFUSING_MODES.filter(
		([, named, refuses]) => refuses(rule, fn) && !named.test(description)
	).map(([mode]) => mode);
	const refused = notUsableIn(refusing);
	switch (rule) {
		case "neither":
			return notUsableIn(
				NAMES_MVM.test(description) ? refusing : ["MvM", ...refusing]
			);
		case "wave":
			return [
				NAMES_WAVE.test(description) ? "" : "In MvM only usable during a wave.",
				refused,
			]
				.filter(Boolean)
				.join(" ");
		case "mvm":
			return "Only usable in MvM, during a wave.";
		case "own":
			return fn === "Item_EscapeTicket"
				? "Only usable while a round runs. Alone with bots, it works after 60 seconds and the first page."
				: "Only usable while a round runs.";
		case "ghost":
			return `${EVERY_ROUND} Not usable as a ghost in Slender Fortress. ${refused}`;
		case "size":
			return `${EVERY_ROUND} In Slender Fortress only while you wait for the next round, not as a ghost. ${refused}`;
		case "warp":
			return `${EVERY_ROUND} Not as a Slender Fortress ghost or proxy, or after you escape. ${refused}`;
		case "round":
			return `${EVERY_ROUND} ${refused}`;
		default:
			return refused;
	}
}

/** The explanation of an item's type, with what the game modes change. */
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
	const fn = item.function ?? "";
	const rule = RULE_OF.get(fn);
	if (rule === "none") {
		return UNUSABLE_EXPLANATION;
	}
	const worn = Object.hasOwn(TYPE_MODE_LINES, type)
		? TYPE_MODE_LINES[type]
		: "";
	const line =
		rule || ANY_TIME.has(fn)
			? consumableLine(rule, fn, item.description ?? "")
			: worn;
	return line ? `${text} ${line}`.trimEnd() : text;
}
