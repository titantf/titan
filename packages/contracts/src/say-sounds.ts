// Say sounds as shop items (#1697): a player types a word in the game chat and
// everyone on the server hears its sound. One row per word: the item's
// `function` (`slug`), its name, the word, its quality and the game files, one
// of which plays each time. Every file is one of TF2's own sounds, so players
// download nothing. No loadout slot: holding a copy is enough.
//
// The game's copy of this table is titan-saysounds/sounds.sp; the test
// scripts/game/say-sounds.test.ts keeps the two the same. A new sound is a new
// row at the END of both: the row number gives the shop item its legacy id.
//
// Pure data: web, native and the server import this file.

/** The stored item type of a say sound. */
export const SAY_SOUND_ITEM_TYPE = "Say Sound";

/** Item names of say sounds start with this. */
export const SAY_SOUND_NAME_PREFIX = "Say Sound: ";

/**
 * Folder under Titan2.1/Content/Items on FastDL for a clip of a sound,
 * `<slug>.mp3`, for the play button on the site. It is empty: Valve's files are
 * not hosted, so these items have no play button (stock-sounds.ts).
 */
export const SAY_SOUND_FOLDER = 84;

export type SaySoundQuality =
	"Common" | "Uncommon" | "Rare" | "Epic" | "Legendary";

export interface SaySound {
	/** Game files, relative to `sound/`; one of them plays each time. */
	files: readonly string[];
	/** What players hear, to follow "everyone hears". */
	hear: string;
	/** The item's name after "Say Sound: ". */
	name: string;
	quality: SaySoundQuality;
	/** The item's `function`. */
	slug: string;
	/** The whole chat message that plays it, in lower case. */
	word: string;
}

/** `before` + 1 to `count` in `digits` digits + `after`, one file per number. */
const numbered = (
	before: string,
	count: number,
	digits: number,
	after: string
): string[] =>
	Array.from(
		{ length: count },
		(_, i) => `${before}${String(i + 1).padStart(digits, "0")}${after}`
	);

const LAUGHING = ["scout", "soldier", "heavy", "medic", "sniper", "spy"];
const FALLING = [
	"demoman_sf12_falling01",
	"heavy_scram2012_falling01",
	"medic_sf12_falling01",
	"scout_sf12_falling01",
	"scout_sf12_falling02",
	"scout_sf12_falling03",
	"soldier_sf12_falling01",
	"soldier_sf12_falling02",
	"spy_sf12_falling01",
	"spy_sf12_falling02",
];

type Row = readonly [
	slug: string,
	name: string,
	word: string,
	quality: SaySoundQuality,
	hear: string,
	files: readonly string[],
];

const ENGINEER = "an Engineer voice line";
const HEAVY = "a Heavy voice line";
const DEMOMAN = "a Demoman voice line";

/** Add new rows at the end. */
const ROWS: readonly Row[] = [
	["nope", "Nope", "nope", "Common", ENGINEER, ["vo/engineer_no01.mp3"]],
	["no", "No", "no", "Common", HEAVY, ["vo/heavy_no02.mp3"]],
	["yes", "Yes", "yes", "Common", HEAVY, ["vo/heavy_yes02.mp3"]],
	["well", "Well", "well", "Common", HEAVY, ["vo/heavy_yes03.mp3"]],
	["how", "How", "how", "Common", HEAVY, ["vo/heavy_jeers09.mp3"]],
	["sss", "Sss", "sss", "Common", DEMOMAN, ["vo/demoman_jeers02.mp3"]],
	["hell", "Hell", "hell", "Common", DEMOMAN, ["vo/demoman_jeers08.mp3"]],
	["boo", "Boo", "boo", "Common", HEAVY, ["vo/heavy_jeers01.mp3"]],
	[
		"patience",
		"Patience",
		"patience",
		"Common",
		"a Medic voice line",
		["vo/medic_jeers06.mp3"],
	],
	[
		"suck",
		"Suck",
		"suck",
		"Common",
		"a Scout voice line",
		["vo/scout_jeers10.mp3"],
	],
	[
		"disaster",
		"Disaster",
		"disaster",
		"Common",
		"a Spy voice line",
		["vo/spy_jeers04.mp3"],
	],
	[
		"whats_the_matter",
		"What's the Matter",
		"what's the matter",
		"Uncommon",
		"the Heavy sing",
		["vo/heavy_singing05.mp3"],
	],
	[
		"plot_twist",
		"Plot Twist",
		"plot twist",
		"Rare",
		"a clap of thunder",
		["ambient_mp3/medieval_thunder2.mp3"],
	],
	[
		"claps",
		"Claps",
		"claps",
		"Uncommon",
		"bored applause",
		["misc/boring_applause_1.wav"],
	],
	[
		"wow",
		"Wow",
		"wow",
		"Uncommon",
		"the killstreak sound",
		["misc/killstreak.wav"],
	],
	[
		"pow",
		"Pow",
		"pow",
		"Uncommon",
		"the Machina's double kill",
		["misc/sniper_railgun_double_kill.wav"],
	],
	[
		"oops",
		"Oops",
		"oops",
		"Uncommon",
		"a slip on a banana",
		["misc/banana_slip.wav"],
	],
	[
		"burp",
		"Burp",
		"burp",
		"Uncommon",
		"a loud burp",
		[
			"vo/taunts/demo/taunt_demo_burp_03.mp3",
			"vo/taunts/engy/eng_guzzle_04_burp.mp3",
		],
	],
	[
		"moan",
		"Moan",
		"moan",
		"Rare",
		"the cry of a critical death",
		numbered("player/crit_death", 5, 1, ".wav"),
	],
	[
		"achievement",
		"Achievement",
		"achievement",
		"Rare",
		"the achievement sound",
		["misc/achievement_earned.wav"],
	],
	[
		"cheers",
		"Cheers",
		"*cheers*",
		"Epic",
		"a cheering crowd",
		[
			...numbered("ambient_mp3/bumper_car_cheer", 3, 1, ".mp3"),
			"passtime/crowd_cheer.wav",
		],
	],
	[
		"howl",
		"Howl",
		"howl",
		"Rare",
		"a wolf howl",
		numbered("vo/wolf_howl_", 3, 2, ".mp3"),
	],
	[
		"ahh",
		"Ahh",
		"ahh",
		"Rare",
		"a mercenary falling a long way",
		FALLING.map((line) => `vo/${line}.mp3`),
	],
	[
		"horn",
		"Horn",
		"*horn*",
		"Epic",
		"a car horn",
		numbered("ambient_mp3/mvm_warehouse/car_horn_", 5, 2, ".mp3"),
	],
	[
		"lol",
		"LOL",
		"lol",
		"Epic",
		"a short laugh",
		LAUGHING.map((name) => `vo/${name}_laughshort01.mp3`),
	],
	[
		"lmao",
		"LMAO",
		"lmao",
		"Legendary",
		"a long laugh",
		LAUGHING.map((name) => `vo/${name}_laughlong01.mp3`),
	],
];

export const SAY_SOUNDS: readonly SaySound[] = ROWS.map(
	([slug, name, word, quality, hear, files]): SaySound => ({
		files,
		hear,
		name,
		quality,
		slug,
		word,
	})
);
