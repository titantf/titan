/**
 * The navigation bar colour (Settings, Look and feel): the old site's
 * "Navigation Bar Color" and "Intensity" (settings.php, colors.php). The
 * account keeps the old fields: `customization.navbar` (a colour name),
 * `customization.intensity` (the shade, 100 to 800) and
 * `customization.inverseNavbar`.
 *
 * "grey" was "Black (Default)" on the old site and is not on its colour page,
 * so grey, or any name not in the palette, is the default: the nav exactly as
 * it is without a colour. The other eleven colours come in the old site's
 * eight shades (Remark's `bg-<colour>-<shade>`, the same hex values).
 *
 * A coloured nav takes the colour as its fill. Its text and icons are white
 * or ink, whichever reads better on it, pushed to black when neither reaches
 * WCAG AA, and every shade the nav draws on top (the current-page pill, the
 * quieter labels) is checked against them, so each of the 88 colours reads.
 *
 * Inverse: on the old site it took the fill away from the bar and left the
 * colour unused. Here the bar always has the page's own colour without a
 * choice, so inverse keeps the page-coloured bar and moves the colour to the
 * text and icons instead, darkened on the light page and lightened on the
 * dark one just enough to reach AA.
 *
 * The choice rides in the look cookie (lib/accent.ts) and is drawn by
 * src/navbar.css from the `--navbar-*` properties on <html>.
 */
import type { CSSProperties } from "react";
import type { Rgb } from "./contrast";
import {
	BLACK,
	contrastRatio,
	MIN_CONTRAST,
	mix,
	shiftToContrast,
	toHex,
	toRgb,
	WHITE,
} from "./contrast";

export const NAVBAR_SHADES = [100, 200, 300, 400, 500, 600, 700, 800] as const;
export type NavbarShade = (typeof NAVBAR_SHADES)[number];

/** The old site's default intensity. */
export const DEFAULT_NAVBAR_SHADE: NavbarShade = 600;

/** The account's colour name for "no colour" (the old "Black (Default)"). */
export const DEFAULT_NAVBAR_NAME = "grey";

/** Shades 100 to 800, from site.css of the old site. */
export const NAVBAR_COLOURS = [
	{
		id: "red",
		name: "Red",
		shades: [
			"#ffdbdc",
			"#ffbfc1",
			"#ffa1a4",
			"#ff8589",
			"#ff666b",
			"#ff4c52",
			"#f2353c",
			"#e62020",
		],
	},
	{
		id: "pink",
		name: "Pink",
		shades: [
			"#ffd9e6",
			"#ffbad2",
			"#ff9ec0",
			"#ff7daa",
			"#ff5e97",
			"#f74584",
			"#eb2f71",
			"#e6155e",
		],
	},
	{
		id: "purple",
		name: "Purple",
		shades: [
			"#eae1fc",
			"#d9c7fc",
			"#c8aefc",
			"#b693fa",
			"#a57afa",
			"#9463f7",
			"#8349f5",
			"#7231f5",
		],
	},
	{
		id: "indigo",
		name: "Indigo",
		shades: [
			"#e1e4fc",
			"#c7cffc",
			"#afb9fa",
			"#96a3fa",
			"#7d8efa",
			"#667afa",
			"#4d64fa",
			"#364ff5",
		],
	},
	{
		id: "blue",
		name: "Blue",
		shades: [
			"#d9e9ff",
			"#b8d7ff",
			"#99c5ff",
			"#79b2fc",
			"#589ffc",
			"#3e8ef7",
			"#247cf0",
			"#0b69e3",
		],
	},
	{
		id: "cyan",
		name: "Cyan",
		shades: [
			"#c2f5ff",
			"#9de6f5",
			"#77d9ed",
			"#54cbe3",
			"#28c0de",
			"#0bb2d4",
			"#0099b8",
			"#007d96",
		],
	},
	{
		id: "teal",
		name: "Teal",
		shades: [
			"#c3f7f2",
			"#92f0e6",
			"#6be3d7",
			"#45d6c8",
			"#28c7b7",
			"#17b3a3",
			"#089e8f",
			"#008577",
		],
	},
	{
		id: "green",
		name: "Green",
		shades: [
			"#c2fadc",
			"#99f2c2",
			"#72e8ab",
			"#49de94",
			"#28d17c",
			"#11c26d",
			"#05a85c",
			"#008c4d",
		],
	},
	{
		id: "yellow",
		name: "Yellow",
		shades: [
			"#fff6b5",
			"#fff39c",
			"#ffed78",
			"#ffe54f",
			"#ffdc2e",
			"#ffcd17",
			"#fcb900",
			"#faa700",
		],
	},
	{
		id: "orange",
		name: "Orange",
		shades: [
			"#ffe1c4",
			"#ffc894",
			"#fab06b",
			"#fa983c",
			"#f57d1b",
			"#eb6709",
			"#de4e00",
			"#b53f00",
		],
	},
	{
		id: "brown",
		name: "Brown",
		shades: [
			"#f5e2da",
			"#e0cdc5",
			"#cfb8b0",
			"#bda299",
			"#ab8c82",
			"#997b71",
			"#82675f",
			"#6b534c",
		],
	},
] as const;

export type NavbarColour = (typeof NAVBAR_COLOURS)[number]["id"];

/** A chosen nav colour; no choice (null) is the default nav. */
export interface NavbarChoice {
	colour: NavbarColour;
	inverse: boolean;
	shade: NavbarShade;
}

export function parseShade(value: unknown): NavbarShade {
	const shade = Number(value);
	return NAVBAR_SHADES.find((s) => s === shade) ?? DEFAULT_NAVBAR_SHADE;
}

function parseColour(value: unknown): NavbarColour | null {
	return NAVBAR_COLOURS.find((c) => c.id === value)?.id ?? null;
}

/** The fill of a colour at a shade, "#rrggbb". */
export function navbarHex(colour: NavbarColour, shade: NavbarShade): string {
	const entry = NAVBAR_COLOURS.find((c) => c.id === colour);
	return entry?.shades[NAVBAR_SHADES.indexOf(shade)] ?? "#000000";
}

/* ------------------------------ account / cookie ----------------------------- */

/** The account's `customization` fields to a choice (null: the default nav). */
export function navbarFromAccount(fields: {
	intensity: number;
	inverseNavbar: boolean;
	navbar: string;
}): NavbarChoice | null {
	const colour = parseColour(fields.navbar);
	if (!colour) {
		return null;
	}
	return {
		colour,
		inverse: fields.inverseNavbar,
		shade: parseShade(fields.intensity),
	};
}

/** A choice to the account's fields; the default is the old site's grey 600. */
export function navbarToAccount(choice: NavbarChoice | null) {
	if (!choice) {
		return {
			intensity: DEFAULT_NAVBAR_SHADE,
			inverseNavbar: false,
			navbar: DEFAULT_NAVBAR_NAME,
		};
	}
	return {
		intensity: choice.shade,
		inverseNavbar: choice.inverse,
		navbar: choice.colour,
	};
}

/** "red-600" (the cookie and `data-navbar`) to a colour and shade. */
export function parseNavbarValue(
	value: string | null | undefined,
	inverse: boolean
): NavbarChoice | null {
	const [name, shade] = (value ?? "").split("-");
	const colour = parseColour(name);
	return colour ? { colour, inverse, shade: parseShade(shade) } : null;
}

export const navbarValue = (choice: NavbarChoice) =>
	`${choice.colour}-${choice.shade}`;

export function sameNavbar(a: NavbarChoice | null, b: NavbarChoice | null) {
	if (!(a && b)) {
		return a === b;
	}
	return (
		a.colour === b.colour && a.shade === b.shade && a.inverse === b.inverse
	);
}

/* --------------------------------- contrast -------------------------------- */

/** Ink: the light theme's `--foreground` (oklch 0.21 0.02 245). */
const INK: Rgb = [17, 25, 33];
/**
 * The surfaces an inverse nav's text sits on, the worst case of each theme:
 * the light `--muted` (oklch 0.95) and the dim dark `--muted` (oklch 0.245),
 * the current-page pill and the phone bar's fill.
 */
export const LIGHT_NAV_SURFACE: Rgb = [235, 239, 243];
export const DARK_NAV_SURFACE: Rgb = [29, 33, 37];

/** What a coloured nav draws with. All "#rrggbb". */
export interface NavbarTokens {
	/** The nav's fill. */
	bg: string;
	/** Text and icons. */
	fg: string;
	/** Quieter text (hints, counts), still AA on `bg` and `pill`. */
	fgMuted: string;
	/** The current page's pill and the hover shape. */
	pill: string;
}

/** White or ink, whichever reads better, made darker when neither passes. */
function foregroundOn(bg: Rgb): Rgb {
	const white = contrastRatio(WHITE, bg);
	if (white >= MIN_CONTRAST && white >= contrastRatio(INK, bg)) {
		return WHITE;
	}
	return toRgb(shiftToContrast(INK, bg, BLACK));
}

/** The tokens of a coloured nav: everything on it passes AA. */
export function navbarTokens(hex: string): NavbarTokens {
	const bg = toRgb(hex);
	const fg = foregroundOn(bg);
	const light = fg === WHITE;
	// The pill is a step toward the text colour, like `--muted` on the page;
	// where that would bring the text under AA it steps the other way.
	let pillHex = toHex(mix(bg, fg, 0.14));
	if (contrastRatio(fg, pillHex) < MIN_CONTRAST) {
		pillHex = toHex(mix(bg, light ? BLACK : WHITE, 0.3));
	}
	// Quieter text: three quarters of the way to the text colour, or closer
	// until it reads on both the fill and the pill.
	const quiet = shiftToContrast(mix(fg, bg, 0.25), toRgb(pillHex), fg);
	return {
		bg: hex,
		fg: toHex(fg),
		fgMuted: shiftToContrast(toRgb(quiet), bg, fg),
		pill: pillHex,
	};
}

/** An inverse nav's text colour, readable on each theme's surfaces. */
export function navbarInk(hex: string): { dark: string; light: string } {
	const color = toRgb(hex);
	return {
		dark: shiftToContrast(color, DARK_NAV_SURFACE, WHITE),
		light: shiftToContrast(color, LIGHT_NAV_SURFACE, BLACK),
	};
}

/** The custom properties src/navbar.css reads, all of them set or none. */
export const NAVBAR_PROPERTIES = [
	"--navbar-bg",
	"--navbar-fg",
	"--navbar-fg-muted",
	"--navbar-pill",
	"--navbar-ink",
] as const;

/** The `--navbar-*` properties for <html>; empty for the default nav. */
export function navbarProperties(
	choice: NavbarChoice | null
): Partial<Record<(typeof NAVBAR_PROPERTIES)[number], string>> {
	if (!choice) {
		return {};
	}
	const hex = navbarHex(choice.colour, choice.shade);
	if (choice.inverse) {
		const ink = navbarInk(hex);
		return { "--navbar-ink": `light-dark(${ink.light}, ${ink.dark})` };
	}
	const tokens = navbarTokens(hex);
	return {
		"--navbar-bg": tokens.bg,
		"--navbar-fg": tokens.fg,
		"--navbar-fg-muted": tokens.fgMuted,
		"--navbar-pill": tokens.pill,
	};
}

/** The same as a React style object (the root layout's <html>). */
export const navbarStyle = (choice: NavbarChoice | null) =>
	navbarProperties(choice) as CSSProperties;
