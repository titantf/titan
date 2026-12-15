import localFont from "next/font/local";

/**
 * The site's faces (apps/web/src/app/fonts.ts), so a docs page reads as a
 * page of titan.tf. Code keeps Geist Mono from the geist package.
 */

/** Text face: Hanken Grotesk (variable, SIL OFL 1.1). */
export const Hanken = localFont({
	display: "swap",
	fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
	src: "./fonts/HankenGrotesk-Variable.woff2",
	variable: "--font-hanken",
	weight: "100 900",
});

/**
 * Display face: Mona Sans (variable weight and width, SIL OFL 1.1), set wide
 * by `.font-display` in global.css. Heavy, wide capitals for the titles, as
 * on the site. The `font-stretch` range must be declared or the browser will
 * not use the width axis.
 */
export const MonaSans = localFont({
	adjustFontFallback: false,
	declarations: [{ prop: "font-stretch", value: "75% 125%" }],
	display: "swap",
	fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
	src: "./fonts/MonaSans-Variable.woff2",
	variable: "--font-mona-sans",
	weight: "200 900",
});
