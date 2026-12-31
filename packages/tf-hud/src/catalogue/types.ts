// The catalogue: every screen a HUD can change and every element on it, with
// the file and panel each one lives in. The layout schema is checked against
// it, the compiler reads it to know where to write, and the builder screen
// lists it. Ids are stable: saved layouts refer to them.

/** The screens of the builder; the first four match Designer's ScreenId. */
export const SCREEN_IDS = [
	"game",
	"scores",
	"menu",
	"classes",
	"team",
	"spectator",
	"winpanel",
	"freezecam",
	"mvm",
] as const;
export type ScreenId = (typeof SCREEN_IDS)[number];

/**
 * What an element is, for the builder's preview drawing. The first group is
 * Designer's ElementKind; the rest cover the elements their preview did not draw.
 */
export type ElementKind =
	| "health"
	| "ammo"
	| "timer"
	| "killfeed"
	| "crosshair"
	| "damage"
	| "uber"
	| "chat"
	| "scoreboard"
	| "menu"
	| "logo"
	| "classes"
	| "loadout"
	| "button"
	| "image"
	| "label"
	| "meter"
	| "panel"
	| "player"
	| "status";

/**
 * How a panel takes a colour: "text" labels use fgcolor, "image" panels tint
 * with drawcolor, "fill" panels paint bgcolor, "none" takes no colour.
 */
export type Paint = "text" | "image" | "fill" | "none";

/** Where a panel is defined: a game path and the block path inside its root. */
export interface PanelRef {
	file: string;
	panel: readonly string[];
}

export type SettingType =
	"bool" | "colour" | "font" | "int" | "number" | "text";

/** An element specific key, like the killfeed's line count. */
export interface SettingDef {
	id: string;
	/** The VDF key written. */
	key: string;
	/** Inclusive bounds; for "text" the bounds of the length. */
	max?: number;
	min?: number;
	name: string;
	/** Where the key goes; the element's own panel when absent. */
	targets?: readonly PanelRef[];
	type: SettingType;
}

/** Flags that tie a panel to a global switch of the layout. */
export interface PanelFlags {
	/** Decoration the minimal mode switch hides. */
	decor?: boolean;
	/** A big HUD number: health, ammo, charge, metal; takes the numbers colour. */
	number?: boolean;
	/** Shows who or where you are; the streamer mode switch hides it. */
	personal?: boolean;
}

/** What elements and parts share: how they paint and what follows them. */
export interface PanelDef extends PanelFlags {
	/**
	 * The full key set of a panel TF2 does not have (the crosshair, the last
	 * damage label); the compiler creates it when the layout uses it.
	 */
	create?: Readonly<Record<string, string>>;
	/** For a part kept in another file than the element's parts file. */
	file?: string;
	id: string;
	/**
	 * The game mode block whose keys win on the board ("if_mvm" for a Mann vs.
	 * Machine panel); unset, the Casual match's if_match.
	 */
	mode?: string;
	name: string;
	paint: Paint;
	/** Block path inside the file's root. */
	panel: readonly string[];
	/** A drop shadow panel in the same file that keeps its offset when this moves. */
	shadow?: readonly string[];
}

/** A child panel of an element, placed relative to the element. */
export type PartDef = PanelDef;

export interface ElementDef extends PanelDef {
	/**
	 * Other panels that take the same placement: the same panel in a sibling
	 * file (spectator and spectatortournament) or a second definition the game
	 * also reads (HudChat in hudlayout.res and basechat.res).
	 */
	also?: readonly PanelRef[];
	/** Game path of the file that places the element. */
	file: string;
	kind: ElementKind;
	parts: readonly PartDef[];
	/** The file of the parts; the element's own file when absent. */
	partsFile?: string;
	settings: readonly SettingDef[];
}

export interface ScreenDef {
	elements: readonly ElementDef[];
	id: ScreenId;
	name: string;
	/** The map backdrop the builder draws behind the screen (Designer's set). */
	set: string;
}
