// How the builder names and draws what @hype/tf-hud defines: the preview
// ratios, the CSS stacks of the built in fonts, the names of the font roles,
// theme colours and switches, the swatches, and the groups of the element list.

import {
	BUILTIN_FONTS,
	type BuiltinFontId,
	type ElementKind,
	FONT_ROLES,
	type FontRole,
	type FontSource,
	type HudLayout,
	type RATIO_IDS,
	type ScreenId,
	type ThemeColour,
} from "@hype/tf-hud";

export type RatioId = (typeof RATIO_IDS)[number];

export const RATIOS: readonly { id: RatioId; name: string; value: number }[] = [
	{ id: "16x9", name: "16:9", value: 16 / 9 },
	{ id: "16x10", name: "16:10", value: 16 / 10 },
	{ id: "4x3", name: "4:3", value: 4 / 3 },
];

export function ratioValue(id: RatioId): number {
	return RATIOS.find((entry) => entry.id === id)?.value ?? 16 / 9;
}

/** The screen picks: short, so all nine fit on one row. */
export const SCREEN_SHORT: Readonly<Record<ScreenId, string>> = {
	classes: "Classes",
	freezecam: "Freeze",
	game: "Game",
	menu: "Menu",
	mvm: "MvM",
	scores: "Scores",
	spectator: "Spectate",
	team: "Teams",
	winpanel: "Round end",
};

const BUILD_STACK = '"TF2 Build", "Arial Narrow", sans-serif';
const SECONDARY_STACK = '"TF2 Secondary", "TF2 Build", sans-serif';

/** The built in fonts the board can draw; each is offered. */
const STACKS: Partial<Record<BuiltinFontId, string>> = {
	arial: "Arial, sans-serif",
	couriernew: '"Courier New", monospace',
	tahoma: "Tahoma, Verdana, sans-serif",
	tf2build: BUILD_STACK,
	tf2secondary: SECONDARY_STACK,
	trebuchet: '"Trebuchet MS", sans-serif',
	verdana: "Verdana, sans-serif",
};

/** The built in fonts a HUD can pick, in the engine's order. */
export const PICKABLE_FONTS = BUILTIN_FONTS.filter((font) => font.id in STACKS);

/** The family the board draws an uploaded font under. */
export function uploadFamily(id: string): string {
	return `titan-hud-${id}`;
}

/** The CSS stack of one of a layout's fonts. */
export function fontStack(source: FontSource): string {
	if (source.kind === "upload") {
		return `"${uploadFamily(source.id)}", sans-serif`;
	}
	return STACKS[source.builtin] ?? "sans-serif";
}

const FILE_ENDING = /\.[a-z0-9]+$/i;

/** What a font is called in the builder. */
export function fontName(source: FontSource): string {
	if (source.kind === "upload") {
		return source.file.replace(FILE_ENDING, "");
	}
	return (
		BUILTIN_FONTS.find((font) => font.id === source.builtin)?.name ??
		source.builtin
	);
}

/** The CSS stack for a family TF2's scheme names. */
const FAMILY_STACKS: Readonly<Record<string, string>> = {
	"arial black": '"Arial Black", Arial, sans-serif',
	tf2: BUILD_STACK,
	"tf2 build": BUILD_STACK,
	"tf2 secondary": SECONDARY_STACK,
	verdana: "Verdana, sans-serif",
};

export function familyStack(family: string): string {
	return FAMILY_STACKS[family.toLowerCase()] ?? "Verdana, sans-serif";
}

/** The font role a scheme family belongs to, as the compiler swaps them. */
export function familyRole(family: string): FontRole | undefined {
	const roles = Object.entries(FONT_ROLES) as [FontRole, readonly string[]][];
	const lower = family.toLowerCase();
	return roles.find(([, families]) =>
		families.some((entry) => entry.toLowerCase() === lower)
	)?.[0];
}

export const ROLE_NAMES: Readonly<Record<FontRole, string>> = {
	numbers: "Numbers",
	small: "Small print",
	text: "Text",
};

/** What TF2 draws each role in until the layout says otherwise. */
export const ROLE_DEFAULTS: Readonly<Record<FontRole, BuiltinFontId>> = {
	numbers: "tf2build",
	small: "verdana",
	text: "tf2secondary",
};

export const THEME_NAMES: Readonly<Record<ThemeColour, string>> = {
	ammoLow: "Low ammo",
	healthBuffed: "Overheal",
	healthLow: "Low health",
	numbers: "Numbers",
	text: "Text",
	uberCharged: "Full ÜberCharge",
};

export const SWATCHES: readonly { hex: string; name: string }[] = [
	{ hex: "#ebe2ca", name: "Cream" },
	{ hex: "#ffffff", name: "White" },
	{ hex: "#f6d264", name: "Yellow" },
	{ hex: "#9cc65a", name: "Green" },
	{ hex: "#57b8ff", name: "BLU" },
	{ hex: "#ff5a4f", name: "RED" },
	{ hex: "#ff63c4", name: "Pink" },
];

export type ToggleId = keyof HudLayout["toggles"];

export const TOGGLES: readonly { id: ToggleId; name: string }[] = [
	{ id: "hitmarker", name: "Hitmarker" },
	{ id: "transparent", name: "See-through viewmodels" },
	{ id: "minmode", name: "Minimal mode" },
	{ id: "streamer", name: "Streamer mode" },
];

/** How the element list groups a screen's elements: by what they are. */
export const ELEMENT_GROUPS: readonly {
	kinds: readonly ElementKind[];
	name: string;
}[] = [
	{
		kinds: ["health", "ammo", "uber", "meter", "crosshair", "damage"],
		name: "You",
	},
	{ kinds: ["timer", "status", "scoreboard"], name: "The match" },
	{ kinds: ["killfeed", "chat", "player", "label"], name: "Text" },
	{
		kinds: ["menu", "logo", "button", "classes", "loadout"],
		name: "Buttons",
	},
	{ kinds: ["image", "panel"], name: "Panels and images" },
];
