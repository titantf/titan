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

/**
 * Text face: Hanken Grotesk (variable, SIL OFL 1.1). Also sets the figures
 * that are marked `font-mono` (tabular, see @hype/ui globals.css).
 */
export const Hanken = localFont({
	display: "swap",
	fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
	src: "./fonts/HankenGrotesk-Variable.woff2",
	variable: "--font-hanken",
	weight: "100 900",
});

/**
 * Display face: Mona Sans (variable weight and width, SIL OFL 1.1), set wide
 * (see `.font-display` in @hype/ui globals.css). Heavy, wide capitals for page
 * titles, the wordmark and big figures. The `font-stretch` range must be
 * declared or the browser will not use the width axis. Preloaded (a <link
 * rel=preload crossorigin>, so the font request matches it): every page's
 * title is set in it, and found only after the stylesheet it was the last
 * request of the first paint, a second late on a phone.
 */
export const MonaSans = localFont({
	adjustFontFallback: false,
	declarations: [{ prop: "font-stretch", value: "75% 125%" }],
	display: "swap",
	fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
	preload: true,
	src: "./fonts/MonaSans-Variable.woff2",
	variable: "--font-mona-sans",
	weight: "200 900",
});
