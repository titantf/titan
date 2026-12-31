// Downloads, Game settings (#844): the words for every TF2 setting the
// launcher can change. What each one does in TF2, its limits and its default
// are in src-tauri/src/game_settings/table.rs, by the same ids.
import { matchesSearch } from "./pack-sections";

export type GameSettingGroup =
	"crosshair" | "graphics" | "hits" | "network" | "playing" | "view";

export type GameSettingControl =
	| { max: number; min: number; step: number; type: "slider" }
	| { options: string[]; type: "choice" }
	| { type: "switch" };

export interface GameSetting {
	/** What Undo goes back to; null for values of the player's own. */
	before: string | null;
	changed: boolean;
	control: GameSettingControl;
	group: GameSettingGroup;
	id: string;
	/** The player's own autoexec.cfg sets it too. */
	inAutoexec: boolean;
	/** TF2 doesn't save it: it counts only when PLAY starts TF2. */
	playOnly: boolean;
	/** "on", "off", a number or an option; null for values of the player's own. */
	value: string | null;
}

export interface GameSettings {
	settings: GameSetting[];
	/** The launch options leave no room, so PLAY starts TF2 without these. */
	tooLong: boolean;
}

/** Part of `Commands` in types.ts. */
export interface GameSettingsCommands {
	get_game_settings: { args: undefined; result: GameSettings };
	/** One setting back to what it was, or all of them without an id. */
	reset_game_settings: { args: { id?: string }; result: GameSettings };
	set_game_setting: {
		args: { id: string; value: string };
		result: GameSettings;
	};
}

/** The page's place: `#downloads/game-settings`. */
export const GAME_SETTINGS_ITEM = "game-settings";

export const GROUPS: { id: GameSettingGroup; title: string }[] = [
	{ id: "view", title: "View" },
	{ id: "crosshair", title: "Crosshair" },
	{ id: "hits", title: "Hits and kills" },
	{ id: "playing", title: "Playing" },
	{ id: "graphics", title: "Graphics" },
	{ id: "network", title: "Connection" },
];

interface Words {
	description: string;
	label: string;
	options?: Record<string, string>;
	/** 0 to 1, shown as 0% to 100%. */
	percent?: boolean;
}

/** TF2's own names for its hit sounds. */
const SOUNDS = {
	beepo: "Beepo",
	default: "Default",
	electro: "Electro",
	notes: "Notes",
	percussion: "Percussion",
	retro: "Retro",
	space: "Space",
	squasher: "Squasher",
	vortex: "Vortex",
};

export const WORDS: Record<string, Words> = {
	addUpDamage: {
		description: "Hits that follow each other quickly show as one number.",
		label: "Add up damage numbers",
	},
	autoReload: {
		description: "Your weapon reloads when you aren't shooting.",
		label: "Reload automatically",
	},
	colourblind: {
		description: "Adds icons where TF2 only uses colour, such as on Jarate.",
		label: "Colour-blind mode",
	},
	crosshair: {
		description: "One shape for every weapon, or the one each weapon has.",
		label: "Crosshair shape",
		options: {
			crosshair1: "Crosshair 1",
			crosshair2: "Crosshair 2",
			crosshair3: "Crosshair 3",
			crosshair4: "Crosshair 4",
			crosshair5: "Crosshair 5",
			crosshair6: "Crosshair 6",
			crosshair7: "Crosshair 7",
			weapon: "Each weapon's own",
		},
	},
	crosshairColour: {
		description: "TF2's own is light grey.",
		label: "Crosshair colour",
		options: {
			cyan: "Cyan",
			green: "Green",
			grey: "Light grey",
			orange: "Orange",
			pink: "Pink",
			red: "Red",
			white: "White",
			yellow: "Yellow",
		},
	},
	crosshairSize: {
		description: "TF2's own is 32.",
		label: "Crosshair size",
	},
	damageNumbers: {
		description: "Shows how much damage each of your hits does.",
		label: "Damage numbers",
	},
	drawWeapon: {
		description: "Off hides the weapon in your hands.",
		label: "Show my weapon",
	},
	fastSwitch: {
		description: "A weapon key switches at once, without the menu.",
		label: "Fast weapon switch",
	},
	fov: {
		description: "How much you see around you. 90 shows the most.",
		label: "Field of view (FOV)",
	},
	frameLimit: {
		description: "The most frames per second TF2 draws.",
		label: "Frame limit",
		options: {
			fps60: "60 FPS",
			fps120: "120 FPS",
			fps144: "144 FPS",
			fps165: "165 FPS",
			fps240: "240 FPS",
			fps300: "300 FPS",
			fps400: "400 FPS",
			none: "No limit",
		},
	},
	graphics: {
		description: "Textures, models, shadows and effects in one go.",
		label: "Graphics quality",
		options: {
			balanced: "Balanced",
			best: "Best looks",
			fastest: "Most frames",
		},
	},
	hitSound: {
		description: "Plays a sound when you hurt an enemy.",
		label: "Hit sound",
	},
	hitSoundKind: {
		description: "A hit sound you installed yourself replaces Default.",
		label: "Which hit sound",
		options: SOUNDS,
	},
	hitVolume: {
		description: "How loud the hit sound is.",
		label: "Hit sound volume",
		percent: true,
	},
	killSound: {
		description: "Plays a sound when your hit kills an enemy.",
		label: "Kill sound",
	},
	killSoundKind: {
		description: "A kill sound you installed yourself replaces Default.",
		label: "Which kill sound",
		options: SOUNDS,
	},
	killVolume: {
		description: "How loud the kill sound is.",
		label: "Kill sound volume",
		percent: true,
	},
	leftHanded: {
		description: "Holds your weapons on the left side of the screen.",
		label: "Left-handed",
	},
	medicCalls: {
		description: "As Medic, see where badly hurt teammates near you are.",
		label: "Show hurt teammates",
	},
	medigunToggle: {
		description: "Click once to heal and once to stop, instead of holding.",
		label: "Medi Gun stays on",
	},
	network: {
		description:
			"How often TF2 and the server talk, and how much room there is for lost data.",
		label: "Connection type",
		options: {
			smooth: "Good connection",
			steady: "Very steady, by cable",
			tf2: "TF2's own",
			unsteady: "Wi-Fi or unsteady",
		},
	},
	rawMouse: {
		description: "Your mouse moves the same whatever your system's speed is.",
		label: "Raw mouse input",
	},
	rezoom: {
		description: "The Sniper zooms back in on his own after a scoped shot.",
		label: "Zoom back in after a shot",
	},
	showFps: {
		description: "At the top of the screen while you play.",
		label: "Show frames per second (FPS)",
	},
	smallWeapons: {
		description: "Your weapon takes up less of the screen.",
		label: "Small weapons",
	},
	weaponFov: {
		description: "Higher moves your weapon further away. TF2's own is 54.",
		label: "Weapon distance",
	},
	weather: {
		description: "On the maps that have it. Off can give more frames.",
		label: "Rain and snow",
	},
};

/** What the entry in Downloads says, and what its search finds it by. */
export const GAME_SETTINGS = {
	description:
		"Set up TF2 with switches and sliders, without writing a config.",
	meta: `${Object.keys(WORDS).length} settings`,
	name: "Game settings",
};

export const matchesGameSettings = (query: string): boolean =>
	matchesSearch(
		{
			description: [
				GAME_SETTINGS.description,
				...Object.values(WORDS).map(({ label }) => label),
			].join(" "),
			name: GAME_SETTINGS.name,
		},
		query
	);

export const labelOf = (id: string): string => WORDS[id]?.label ?? id;

/** A value the way the page writes it: "On", "75%", "144 FPS". */
export function valueText(
	{ control, id }: Pick<GameSetting, "control" | "id">,
	value: string | null
): string {
	if (value === null) {
		return "Your own";
	}
	if (control.type === "switch") {
		return value === "on" ? "On" : "Off";
	}
	const words = WORDS[id];
	if (control.type === "choice") {
		return words?.options?.[value] ?? value;
	}
	return words?.percent ? `${Math.round(Number(value) * 100)}%` : value;
}

/** Where the slider stands: a value outside its limits sits at the end. */
export const sliderAt = (
	{ max, min }: { max: number; min: number },
	value: string | null
): number => Math.min(max, Math.max(min, Number(value ?? min)));

/** The groups with their settings, in the page's order. */
export const inGroups = (settings: readonly GameSetting[]) =>
	GROUPS.map((group) => ({
		...group,
		settings: settings.filter((setting) => setting.group === group.id),
	})).filter((group) => group.settings.length > 0);
