// The looped music kinds of the Staff Item Editor, apart from
// ./staff-item-kinds so that file stays short. The function of each is
// "<sound>,<loop seconds>" (titan-effects/cache.sp). The say sounds, the
// entrance themes and the spray sounds are here for the same reason; theirs is
// a slug of ./say-sounds or ./entrance-spray-sounds. So are the round start
// music and the round music, of ./round-music.

import {
	ENTRANCE_THEME_FUNCTION_FORMAT,
	ENTRANCE_THEME_ITEM_TYPE,
	SPRAY_SOUND_FUNCTION_FORMAT,
	SPRAY_SOUND_ITEM_TYPE,
} from "./entrance-spray-sounds";
import {
	ROUND_MUSIC_FUNCTION_FORMAT,
	ROUND_MUSIC_ITEM_TYPE,
	ROUND_START_MUSIC_FUNCTION_FORMAT,
	ROUND_START_MUSIC_ITEM_TYPE,
} from "./round-music";
import { SAY_SOUND_FOLDER, SAY_SOUND_ITEM_TYPE } from "./say-sounds";
import type { ItemKindDef } from "./staff-item-kinds";

export const MUSIC_ITEM_KINDS: readonly ItemKindDef[] = [
	{
		group: "sound",
		id: "dispenserTheme",
		input: "soundSeconds",
		label: "Dispenser music",
		soundDir: 22,
		types: ["Dispenser Theme"],
	},
	{
		group: "sound",
		id: "spawnMusic",
		input: "soundSeconds",
		label: "Spawn music",
		soundDir: 78,
		types: ["Spawn Music"],
	},
	{
		group: "sound",
		id: "upgradeMusic",
		input: "soundSeconds",
		label: "Upgrade station music",
		soundDir: 81,
		types: ["Upgrade Station Music"],
	},
	{
		group: "sound",
		id: "saySound",
		input: "sound",
		label: "Say sound",
		soundDir: SAY_SOUND_FOLDER,
		types: [SAY_SOUND_ITEM_TYPE],
	},
	// The rest play TF2's own files, so they have no soundDir (#303, #305,
	// #306). The site plays the copies that ./stock-sounds names (#7062).
	{
		functionFormat: ENTRANCE_THEME_FUNCTION_FORMAT,
		group: "sound",
		id: "entranceTheme",
		input: "sound",
		label: "Entrance theme",
		types: [ENTRANCE_THEME_ITEM_TYPE],
	},
	{
		functionFormat: SPRAY_SOUND_FUNCTION_FORMAT,
		group: "sound",
		id: "spraySound",
		input: "sound",
		label: "Spray sound",
		types: [SPRAY_SOUND_ITEM_TYPE],
	},
	{
		functionFormat: ROUND_START_MUSIC_FUNCTION_FORMAT,
		group: "sound",
		id: "roundStartMusic",
		input: "sound",
		label: "Round start music",
		types: [ROUND_START_MUSIC_ITEM_TYPE],
	},
	{
		functionFormat: ROUND_MUSIC_FUNCTION_FORMAT,
		group: "sound",
		id: "roundMusic",
		input: "sound",
		label: "Round music",
		types: [ROUND_MUSIC_ITEM_TYPE],
	},
];
