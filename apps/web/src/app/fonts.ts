import localFont from "next/font/local";

/**
 * Geist Mono with `preload: false`: only small mono spans (amounts, ids,
 * keyboard hints) use it, so it should not compete with the page for
 * bandwidth on every route (`geist/font/mono` preloads it everywhere).
 * Same file, variable and fallbacks as the geist package's own instance.
 */
export const GeistMono = localFont({
	adjustFontFallback: false,
	fallback: [
		"ui-monospace",
		"SFMono-Regular",
		"Roboto Mono",
		"Menlo",
		"Monaco",
		"Liberation Mono",
		"DejaVu Sans Mono",
		"Courier New",
		"monospace",
	],
	preload: false,
	src: "../../node_modules/geist/dist/fonts/geist-mono/GeistMono-Variable.woff2",
	variable: "--font-geist-mono",
	weight: "100 900",
});

/*
 * The site's two faces, each in two files (fonts/README.md): the letters,
 * digits and marks of English text, which every page uses, and the rest
 * (accents, less common signs), which a browser fetches only for a page that
 * shows one. A preloaded file shares a phone's line with the stylesheet, so its
 * size is time before the first paint (#1459): only the small text face is.
 * site-fonts.css puts the two halves and the system fonts in one stack.
 */

/**
 * Text face: Hanken Grotesk (variable, SIL OFL 1.1). Also sets the figures
 * that are marked `font-mono` (tabular, see @hype/ui globals.css). The system
 * font sized like it, for the moment before it is in, is in site-fonts.css.
 */
export const Hanken = localFont({
	adjustFontFallback: false,
	display: "swap",
	preload: true,
	src: "./fonts/HankenGrotesk-Core.woff2",
	variable: "--font-hanken-core",
	weight: "100 900",
});

export const HankenRest = localFont({
	adjustFontFallback: false,
	declarations: [
		{
			prop: "unicode-range",
			value:
				"U+A1-B6, U+B8-D6, U+D8-FF, U+102, U+131, U+152-153, U+2C6, U+2DA, U+2DC, U+300-301, U+303-304, U+308-309, U+323, U+201A, U+201E, U+2039-203A, U+2044, U+2122, U+2212, U+2215",
		},
	],
	display: "swap",
	preload: false,
	src: "./fonts/HankenGrotesk-Rest.woff2",
	variable: "--font-hanken-rest",
	weight: "100 900",
});

/**
 * Display face: Mona Sans (variable weight and width, SIL OFL 1.1), set wide
 * (see `.font-display` in @hype/ui globals.css). Heavy, wide capitals for page
 * titles, the wordmark and big figures. The `font-stretch` range must be
 * declared or the browser will not use the width axis. Not preloaded: its 67 KB
 * held the stylesheet back, and with it the whole first paint of a phone. Until
 * it is in, titles show in "Mona Fallback" (site-fonts.css), which is as wide.
 */
export const MonaSans = localFont({
	adjustFontFallback: false,
	declarations: [{ prop: "font-stretch", value: "75% 125%" }],
	display: "swap",
	preload: false,
	src: "./fonts/MonaSans-Core.woff2",
	variable: "--font-mona-sans-core",
	weight: "200 900",
});

export const MonaSansRest = localFont({
	adjustFontFallback: false,
	declarations: [
		{ prop: "font-stretch", value: "75% 125%" },
		{
			prop: "unicode-range",
			value:
				"U+A1-AC, U+AE-B4, U+B6, U+B8-D6, U+D8-FF, U+102, U+131, U+152-153, U+2C6, U+2DA, U+2DC, U+300-301, U+303-304, U+308-309, U+323, U+201A, U+201E, U+2039-203A, U+2044, U+2122, U+2191, U+2193, U+2212",
		},
	],
	display: "swap",
	preload: false,
	src: "./fonts/MonaSans-Rest.woff2",
	variable: "--font-mona-sans-rest",
	weight: "200 900",
});
