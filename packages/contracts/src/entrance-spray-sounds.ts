// Entrance Themes (#303) and Spray Sounds (#306): two item types that play one
// of TF2's own sounds in game, so players download nothing. An Entrance Theme
// plays for everyone on the server when its owner joins, a Spray Sound in
// place of the spray can when its owner sprays. The item's `function` is the
// `slug` of a row here.
//
// The game's copy of these rows is titan-effects/stocksounds.sp; the test
// scripts/game/entrance-spray-sounds.test.ts keeps the two the same. A new
// sound is a new row at the END of both: the row number gives the shop item
// its legacy id.
//
// Pure data: web, native and the server import this file.

/** The stored item types; the names of their items start with them. */
export const ENTRANCE_THEME_ITEM_TYPE = "Entrance Theme";
export const SPRAY_SOUND_ITEM_TYPE = "Spray Sound";

/** Their loadout slots, one each. */
export const ENTRANCE_THEME_SLOT_ID = 87;
export const SPRAY_SOUND_SLOT_ID = 88;

/** An entrance is heard by the whole server, so it is short. */
export const ENTRANCE_THEME_MAX_SECONDS = 8;
export const SPRAY_SOUND_MAX_SECONDS = 3;

export type GameSoundQuality =
	"Common" | "Uncommon" | "Rare" | "Epic" | "Legendary";

export interface GameSound {
	/** The game file, relative to `sound/`. */
	file: string;
	/** What players hear, to follow "everyone hears". */
	hear: string;
	/** The item's name after its type. */
	name: string;
	quality: GameSoundQuality;
	/** How long the file plays. */
	seconds: number;
	/** The item's `function`. */
	slug: string;
}

type Row = readonly [
	slug: string,
	name: string,
	quality: GameSoundQuality,
	seconds: number,
	hear: string,
	file: string,
];

const sound = ([slug, name, quality, seconds, hear, file]: Row): GameSound => ({
	file,
	hear,
	name,
	quality,
	seconds,
	slug,
});

const THEME_ROWS: readonly Row[] = [
	[
		"crowd_cheer",
		"Cheering Crowd",
		"Common",
		4.7,
		"a crowd cheering",
		"passtime/crowd_cheer.wav",
	],
	[
		"crowd_boo",
		"Booing Crowd",
		"Common",
		7.1,
		"a crowd booing",
		"passtime/crowd_boo.wav",
	],
	[
		"whistle",
		"Referee Whistle",
		"Common",
		2.6,
		"a referee's whistle",
		"passtime/whistle.wav",
	],
	[
		"ship_horn",
		"Ship Horn",
		"Uncommon",
		6.2,
		"the horn of a ship",
		"ambient_mp3/mvm_warehouse/ship_horn_01.mp3",
	],
	[
		"stadium_horn",
		"Stadium Horn",
		"Uncommon",
		5.1,
		"the horn of a stadium",
		"passtime/horn_big.wav",
	],
	[
		"strongman_bell",
		"Strongman Bell",
		"Uncommon",
		3,
		"the bell of a strongman game",
		"misc/halloween/strongman_bell_01.wav",
	],
	[
		"war_conch",
		"War Conch",
		"Rare",
		3.6,
		"the Concheror's horn",
		"items/samurai/tf_conch.wav",
	],
	[
		"zen_bell",
		"Zen Bell",
		"Rare",
		8,
		"a deep temple bell",
		"items/japan_fundraiser/tf_zen_bell_01.wav",
	],
	[
		"rank_up",
		"Rank Up",
		"Rare",
		2.9,
		"the sound of a new rank",
		"ui/mm_rank_up.wav",
	],
	[
		"trombone",
		"Trombone",
		"Epic",
		3.5,
		"a few notes on the trombone",
		"music/trombonetauntv2.mp3",
	],
	[
		"happy_birthday",
		"Happy Birthday",
		"Epic",
		7.6,
		"TF2's birthday tune",
		"misc/happy_birthday.wav",
	],
	[
		"champion",
		"Champion",
		"Legendary",
		7.9,
		"the fanfare of a high rank",
		"ui/mm_rank_four_achieved.wav",
	],
];

const SPRAY_ROWS: readonly Row[] = [
	[
		"banana_slip",
		"Banana Slip",
		"Common",
		0.5,
		"somebody slip on a banana",
		"misc/banana_slip.wav",
	],
	[
		"ball_smack",
		"Ball Smack",
		"Common",
		1.6,
		"a ball being hit",
		"passtime/ball_smack.wav",
	],
	[
		"jar_smash",
		"Jar Smash",
		"Common",
		1.4,
		"a jar break",
		"weapons/jar_explode.wav",
	],
	[
		"flame_out",
		"Put Out",
		"Uncommon",
		2,
		"flames going out",
		"player/flame_out.wav",
	],
	[
		"flame_burst",
		"Burst of Flames",
		"Uncommon",
		2.5,
		"something catch fire",
		"misc/flame_engulf.wav",
	],
	[
		"bumper_car",
		"Bumper Car Horn",
		"Uncommon",
		0.4,
		"the horn of a bumper car",
		"player/taunt_bumper_car_horn.wav",
	],
	[
		"bell",
		"Bell",
		"Rare",
		1.4,
		"one ring of a bell",
		"player/taunt_sfx_bell_single.wav",
	],
	[
		"jingle_bells",
		"Jingle Bells",
		"Rare",
		1.6,
		"jingle bells",
		"misc/jingle_bells/jingle_bells_nm_01.wav",
	],
	[
		"paint_can",
		"Paint Can",
		"Epic",
		1.1,
		"a can of paint",
		"ui/item_paint_can_pickup.wav",
	],
	[
		"cash_in",
		"Cash In",
		"Legendary",
		0.7,
		"credits coming in",
		"ui/credits_updated.wav",
	],
];

export const ENTRANCE_THEMES: readonly GameSound[] = THEME_ROWS.map(sound);
export const SPRAY_SOUNDS: readonly GameSound[] = SPRAY_ROWS.map(sound);

/** One of the slugs and nothing else: the game plays no other sound. */
const oneOf = (sounds: readonly GameSound[]): RegExp =>
	new RegExp(`^(?:${sounds.map(({ slug }) => slug).join("|")})$`);

export const ENTRANCE_THEME_FUNCTION_FORMAT = oneOf(ENTRANCE_THEMES);
export const SPRAY_SOUND_FUNCTION_FORMAT = oneOf(SPRAY_SOUNDS);
