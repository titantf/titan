// Sound items the game plays from TF2's own files (#639, #1448, #1697, #7062).
// Players have those files already, so the game downloads nothing. For the play
// buttons of the site FastDL keeps an .mp3 copy of each file named here. They
// are Valve's files, so they are never in the repository.
import {
	ENTRANCE_THEME_ITEM_TYPE,
	ENTRANCE_THEMES,
	type GameSound,
	SPRAY_SOUND_ITEM_TYPE,
	SPRAY_SOUNDS,
} from "./entrance-spray-sounds";
import {
	ROUND_MUSIC,
	ROUND_MUSIC_ITEM_TYPE,
	ROUND_START_MUSIC,
	ROUND_START_MUSIC_ITEM_TYPE,
} from "./round-music";
import { SAY_SOUND_ITEM_TYPE, SAY_SOUNDS } from "./say-sounds";

type Row = readonly [item: string, files: readonly string[]];

const rowsOf = (type: string, sounds: readonly GameSound[]): Row[] =>
	sounds.map(({ file, slug }) => [`${type}/${slug}`, [file]]);

const DUCKS =
	"vo/halloween_merasmus/sf14_merasmus_minigame_duckhunt_bonusducks_0";

/**
 * The game files of each, relative to `sound/`, by "<type>/<function>". Bonus
 * Ducks plays Merasmus's duck hunt lines, "Clowns Are Scary" a Halloween scream
 * (its own file never existed, #639), the Taunt Music "Explosion" is a
 * blast (#2277), and the first Upgrade Station Music is TF2's own unused track.
 */
const STOCK_SOUNDS: ReadonlyMap<string, readonly string[]> = new Map([
	["Battle Call/82", [1, 2, 3].map((line) => `${DUCKS}${line}.mp3`)],
	[
		"Battle Call/1776",
		[1, 2, 3, 4, 5, 6, 7, 8].map((line) => `vo/halloween_scream${line}.mp3`),
	],
	["Taunt Reaction/143", ["weapons/explode3.wav"]],
	[
		"Upgrade Station Music/tf_music_upgrade_machine",
		["items/tf_music_upgrade_machine.wav"],
	],
	...SAY_SOUNDS.map(
		({ files, slug }): Row => [`${SAY_SOUND_ITEM_TYPE}/${slug}`, files]
	),
	...rowsOf(ENTRANCE_THEME_ITEM_TYPE, ENTRANCE_THEMES),
	...rowsOf(SPRAY_SOUND_ITEM_TYPE, SPRAY_SOUNDS),
	...rowsOf(ROUND_START_MUSIC_ITEM_TYPE, ROUND_START_MUSIC),
	...rowsOf(ROUND_MUSIC_ITEM_TYPE, ROUND_MUSIC),
]);

/**
 * TF2's own files that an item plays, one of them each time. Null for an item
 * with a file of ours. A looping track is "<sound>,<seconds>".
 */
export function stockSoundFiles(
	type: string | null | undefined,
	fn: string | null | undefined
): readonly string[] | null {
	const name = (fn ?? "").split(",")[0]?.trim();
	return STOCK_SOUNDS.get(`${(type ?? "").trim()}/${name}`) ?? null;
}

const SOUND_FILE_END = /\.(?:mp3|wav)$/;

/** The name of the copy of a game file: "passtime/whistle.wav" is "passtime-whistle". */
export const stockSoundName = (file: string): string =>
	file.replace(SOUND_FILE_END, "").replaceAll("/", "-");

/** The name of every copy on FastDL. */
export const STOCK_SOUND_NAMES: ReadonlySet<string> = new Set(
	[...STOCK_SOUNDS.values()].flat().map(stockSoundName)
);

/** The function of an item that plays TF2's own files, else null. */
export function stockSoundFunction(item: {
	function?: string | null;
	type?: string | null;
}): string | null {
	const fn = item.function?.trim();
	return fn && stockSoundFiles(item.type, fn) ? fn : null;
}
