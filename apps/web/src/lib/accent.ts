/**
 * The player's look: accent colour, dark depth, full width and the
 * navigation bar colour (lib/navbar.ts).
 *
 * Accents are the twelve themes of the old titan.tf site (same names, so the
 * account's `customization.theme` carries over). The old default, "grey",
 * is Titan blue here, hype's default, and the team colours lead the list.
 * Each accent recolours the brand tokens only (`[data-accent]` in
 * @hype/ui globals.css, AA-checked in globals.contrast.test.ts).
 *
 * The look lives in one cookie, so the server can set the attributes on
 * <html> and the first paint already has it. A signed-in player's choice is
 * also saved to their account and follows them to every device
 * (components/site/look-sync.tsx).
 */
import { type NavbarChoice, navbarValue, parseNavbarValue } from "./navbar";

export const ACCENTS = [
	{ id: "titan", name: "Titan blue", team: "BLU", swatch: "bg-accent-titan" },
	{ id: "red", name: "Red", team: "RED", swatch: "bg-accent-red" },
	{ id: "yellow", name: "Yellow", team: "YLW", swatch: "bg-accent-yellow" },
	{ id: "green", name: "Green", team: "GRN", swatch: "bg-accent-green" },
	{ id: "cyan", name: "Cyan", team: null, swatch: "bg-accent-cyan" },
	{ id: "teal", name: "Teal", team: null, swatch: "bg-accent-teal" },
	{ id: "blue", name: "Cobalt", team: null, swatch: "bg-accent-blue" },
	{ id: "indigo", name: "Indigo", team: null, swatch: "bg-accent-indigo" },
	{ id: "purple", name: "Purple", team: null, swatch: "bg-accent-purple" },
	{ id: "pink", name: "Pink", team: null, swatch: "bg-accent-pink" },
	{ id: "orange", name: "Orange", team: null, swatch: "bg-accent-orange" },
	{ id: "brown", name: "Brown", team: null, swatch: "bg-accent-brown" },
] as const;

export type Accent = (typeof ACCENTS)[number]["id"];

/** The four TF2 team colours, for the small pickers in the rail and drawer. */
export const TEAM_ACCENTS = ACCENTS.filter((accent) => accent.team !== null);

export const DEFAULT_ACCENT: Accent = "titan";

/**
 * "dim": the graphite dark page; "black": the full-black one (default);
 * "classic": Classic Titan, the blue slate of the old titan.tf site.
 */
export type Depth = "black" | "dim" | "classic";

/** A depth from the cookie or `<html data-depth>`; anything else is black. */
export function parseDepth(value: string | null | undefined): Depth {
	return value === "dim" || value === "classic" ? value : "black";
}

export interface Look {
	accent: Accent;
	depth: Depth;
	/**
	 * "Show other players' flair" (Settings, Profile flair). Off: other
	 * players' hats, frames, backdrops, nameplates, name styles, banners and
	 * effects are not drawn (`[data-flair-others="off"]`, components/flair);
	 * your own still shows to you. Kept in this browser, like the quiet look.
	 */
	flairOthers: boolean;
	/**
	 * "Full width" in Settings: every page uses the whole window instead of
	 * the centred column (`[data-full-width]` in src/site-looks.css). Saved on
	 * the account like the accent.
	 */
	fullWidth: boolean;
	/** The navigation bar colour; null is the default nav (lib/navbar.ts). */
	navbar: NavbarChoice | null;
	/**
	 * The quiet look: one narrow column, a rail of words, the system's own
	 * typeface and hairlines in place of filled cards (`[data-quiet]` in
	 * src/site-looks.css). Kept in this browser only until the account has a field.
	 */
	quiet: boolean;
}

export const DEFAULT_LOOK: Look = {
	accent: DEFAULT_ACCENT,
	depth: "black",
	flairOthers: true,
	fullWidth: false,
	navbar: null,
	quiet: false,
};

export const LOOK_COOKIE = "titan-look";
/** The cookie before accents: one of blu, red, ylw, grn. Still read. */
export const LEGACY_TEAM_COOKIE = "titan-team";
export const LOOK_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

const LEGACY_TEAMS: Record<string, Accent> = {
	blu: "titan",
	grn: "green",
	red: "red",
	ylw: "yellow",
};

export function parseAccent(value: string | null | undefined): Accent {
	return ACCENTS.find((accent) => accent.id === value)?.id ?? DEFAULT_ACCENT;
}

/** The account's `customization.theme` (old site names) to an accent. */
export function accentFromAccount(theme: string | null | undefined): Accent {
	return theme === "grey" ? DEFAULT_ACCENT : parseAccent(theme);
}

/** An accent to the account's `customization.theme`. */
export function accentToAccount(accent: Accent): string {
	return accent === DEFAULT_ACCENT ? "grey" : accent;
}

/**
 * The account's `customization.dark` (0 system, 1 dark, 2 light, 3 lights
 * out, 4 Classic Titan).
 */
export function depthFromAccount(dark: number): Depth | null {
	if (dark === 1) {
		return "dim";
	}
	if (dark === 3) {
		return "black";
	}
	if (dark === 4) {
		return "classic";
	}
	return null;
}

export function parseLook(
	value: string | null | undefined,
	legacyTeam?: string | null
): Look {
	if (!value) {
		return {
			...DEFAULT_LOOK,
			accent: LEGACY_TEAMS[legacyTeam ?? ""] ?? DEFAULT_ACCENT,
		};
	}
	const params = new URLSearchParams(value);
	return {
		accent: parseAccent(params.get("accent")),
		depth: parseDepth(params.get("depth")),
		flairOthers: params.get("noflair") !== "1",
		fullWidth: params.get("full") === "1",
		navbar: parseNavbarValue(params.get("nav"), params.get("navinv") === "1"),
		quiet: params.get("quiet") === "1",
	};
}

export function serializeLook(look: Look): string {
	const params = new URLSearchParams({ accent: look.accent });
	if (look.depth !== "black") {
		params.set("depth", look.depth);
	}
	if (look.fullWidth) {
		params.set("full", "1");
	}
	if (look.quiet) {
		params.set("quiet", "1");
	}
	if (!look.flairOthers) {
		params.set("noflair", "1");
	}
	if (look.navbar) {
		params.set("nav", navbarValue(look.navbar));
		if (look.navbar.inverse) {
			params.set("navinv", "1");
		}
	}
	return params.toString();
}

/**
 * The attributes for <html>: none for the defaults. The nav colour's custom
 * properties go on its `style` (navbarProperties in lib/navbar.ts).
 */
export function lookAttributes(look: Look) {
	return {
		"data-accent": look.accent === DEFAULT_ACCENT ? undefined : look.accent,
		"data-depth": look.depth === "black" ? undefined : look.depth,
		"data-flair-others": look.flairOthers ? undefined : "off",
		"data-full-width": look.fullWidth ? "" : undefined,
		"data-navbar": look.navbar ? navbarValue(look.navbar) : undefined,
		"data-navbar-inverse": look.navbar?.inverse ? "" : undefined,
		"data-quiet": look.quiet ? "" : undefined,
	};
}
