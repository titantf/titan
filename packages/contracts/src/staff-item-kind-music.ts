// The looped music kinds of the Staff Item Editor, apart from
// ./staff-item-kinds so that file stays short. The function of each is
// "<sound>,<loop seconds>" (titan-effects/cache.sp).

import type { ItemKindDef } from "./staff-item-kinds";

export const MUSIC_ITEM_KINDS: readonly ItemKindDef[] = [
	{
		group: "sound",
		hint: "Music looped by the player's dispenser. The length is how long one loop lasts.",
		id: "dispenserTheme",
		input: "soundSeconds",
		label: "Dispenser music",
		soundDir: 22,
		types: ["Dispenser Theme"],
	},
	{
		group: "sound",
		hint: "Music looped for the player while they are in their team's spawn room. The length is how long one loop lasts.",
		id: "spawnMusic",
		input: "soundSeconds",
		label: "Spawn music",
		soundDir: 78,
		types: ["Spawn Music"],
	},
	{
		group: "sound",
		hint: "Music looped for the player while they are in an MvM upgrade station. The length is how long one loop lasts.",
		id: "upgradeMusic",
		input: "soundSeconds",
		label: "Upgrade station music",
		soundDir: 81,
		types: ["Upgrade Station Music"],
	},
];
