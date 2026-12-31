/**
 * Staff console: the theme of each game server's map, its sky, light, fog and colours
 * (`/api/servers/admin/themes*`, titantf/titan#330).
 *
 * A choice goes to the server as an `sm_theme` command, the same one the
 * in-game menu `!themes` uses. The server keeps it in its own file and reports
 * what is on and why (`POST /api/game/v1/themes/report`,
 * `@hype/game-contract` domains/server-themes.ts).
 */

import type { StaffServerPlace } from "./staff-server-place";

export interface ServerTheme {
	/** One line on how it looks. */
	hint: string;
	/** Its name in the plugin and in `sm_theme`. */
	name: string;
	title: string;
}

/** The themes of titan-seasonal/themes_table.sp, in the order of its menu. */
export const SERVER_THEMES: readonly ServerTheme[] = [
	{ hint: "Dark sky, dim light", name: "night", title: "Night" },
	{ hint: "Grey clouds, rain and lightning", name: "storm", title: "Storm" },
	{ hint: "Pale sky, thick fog", name: "foggy", title: "Foggy morning" },
	{ hint: "Red evening sky", name: "sunset", title: "Sunset" },
	{ hint: "White fog and snow", name: "blizzard", title: "Blizzard" },
	{
		hint: "The darkest one, with rain and lightning",
		name: "stormynight",
		title: "Stormy night",
	},
	{ hint: "Dark sky and snow", name: "snowynight", title: "Snowy night" },
	{ hint: "Dark sky, thick fog", name: "mistynight", title: "Misty night" },
	{ hint: "Purple Halloween night", name: "spooky", title: "Spooky" },
	{ hint: "Violet sky after sunset", name: "twilight", title: "Twilight" },
	{ hint: "Bright and warm", name: "summer", title: "Summer" },
	{ hint: "Falling leaves, warm colours", name: "autumn", title: "Autumn" },
	{ hint: "Clear, cold light", name: "frosty", title: "Frosty day" },
	{ hint: "Sand in the air", name: "windy", title: "Windy and dusty" },
	{
		hint: "The night of Ghost Town, very dark",
		name: "ghosttown",
		title: "Ghost Town",
	},
	{
		hint: "Heavy clouds, dark and grey",
		name: "nightfall",
		title: "Nightfall",
	},
	{ hint: "Black sky, very dark", name: "doublecross", title: "Double Cross" },
	{ hint: "Overcast sky and rain", name: "rainy", title: "Rainy" },
	{ hint: "Dark sky and rain", name: "rainynight", title: "Rainy night" },
	{ hint: "Blue sky and rain", name: "sunshower", title: "Sun shower" },
	{ hint: "Warm night with fireflies", name: "fireflies", title: "Fireflies" },
	{ hint: "Last golden light, dark clouds", name: "dusk", title: "Dusk" },
	{ hint: "Blue sky with small clouds", name: "spring", title: "Spring" },
	{ hint: "Pale mountains and snow", name: "winter", title: "Winter" },
	{
		hint: "Purple night with falling leaves",
		name: "harvestnight",
		title: "Harvest night",
	},
	{
		hint: "Orange glow and low mist",
		name: "halloweennight",
		title: "Halloween night",
	},
	{ hint: "Candy hills and bright light", name: "pyroland", title: "Pyroland" },
	{ hint: "Pyroland in softer colours", name: "rainbow", title: "Rainbow" },
	{ hint: "Sunlight through dark clouds", name: "island", title: "Island" },
];

/** The map's own look. */
export const THEME_NONE = "none";
/** Another theme on every map. */
export const THEME_RANDOM = "random";
/** Takes a choice back: the next one in line counts again. */
export const THEME_AUTO = "auto";

/** A mix of an admin that is not saved as a preset. */
export const THEME_CUSTOM = "custom";

/** Where a choice counts: this map until it ends, this map always, every map. */
export const THEME_WHERES = ["now", "always", "every"] as const;
export type ThemeWhere = (typeof THEME_WHERES)[number];

/** Who chose the theme that is on. */
export type ServerThemeFrom =
	"admin" | "date" | "every" | "item" | "map" | "nobody";

const TITLES = new Map<string, string>([
	...SERVER_THEMES.map(({ name, title }) => [name, title] as const),
	[THEME_AUTO, "The usual look"],
	[THEME_CUSTOM, "A custom mix"],
	[THEME_NONE, "The map's own look"],
	[THEME_RANDOM, "Random"],
]);

/** The title of a theme or choice; one the website does not know yet by its name. */
export const themeTitle = (name: string): string => TITLES.get(name) ?? name;

export const isServerTheme = (name: string): boolean =>
	SERVER_THEMES.some((theme) => theme.name === name);

/** The last choice staff sent to a server. */
export interface ServerThemeAsked {
	/** What the server answered; null while it has not. */
	answer: string | null;
	at: string;
	map: string;
	theme: string;
	/** The answer, or the report after it, is still on its way. */
	waiting: boolean;
	where: string;
}

export interface ServerThemeState extends StaffServerPlace {
	/** Saved for this map, every time it runs; "" = nothing. */
	always: string;
	asked: ServerThemeAsked | null;
	enabled: boolean;
	/** Saved for every map; "" = nothing. */
	every: string;
	from: ServerThemeFrom;
	id: string;
	/** The map of the last report. */
	map: string;
	/** Chosen for the next map only; "" = nothing. */
	next: string;
	/** The map is a night map by itself. */
	night: boolean;
	/** Chosen for this map until it ends; "" = nothing. */
	now: string;
	/** When the server last reported; null = never. */
	reportedAt: string | null;
	/** What the map has now; `none` = its own look. */
	theme: string;
}

export interface ServerThemeList {
	items: ServerThemeState[];
}
