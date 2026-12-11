// The look of titan.tf's dark theme, for the image cards. Colours are the
// dark tokens of packages/ui/src/styles/globals.css (oklch converted to sRGB
// hex) and the brand kit (apps/web/public/brand/kit/README.txt). The mark is
// the brand file's geometry, as in apps/web/src/components/site/logo.tsx.

export const COLORS = {
	/** --background (dark): the page. */
	background: "#000000",
	/** --border (dark): oklch(1 0.03 245 / 13%). */
	border: "rgba(239, 255, 255, 0.13)",
	/** Titan blue, --brand. */
	brand: "#4bdeff",
	/** Ink, --brand-foreground: text on Titan blue. */
	brandInk: "#111921",
	/** Podium metals (apps/web achievements-coin.css, --m-mid). */
	bronze: "#c47b3f",
	/** --card (dark). */
	card: "#111315",
	/** --foreground (dark). */
	foreground: "#eff4f9",
	gold: "#f3c14b",
	/** --muted (dark). */
	muted: "#171a1d",
	/** --muted-foreground (dark). */
	mutedForeground: "#9ba6b1",
	/** --secondary (dark): row stripes and chips. */
	secondary: "#1c2023",
	silver: "#cfd7de",
	/** --tint (dark): oklch(1 0.03 245 / 6.5%). */
	tint: "rgba(239, 255, 255, 0.065)",
} as const;

/** Font family names as registered with satori (fonts.ts). */
export const FONT = {
	/** Mona Sans, extra bold, wide: titles, the wordmark, big figures. */
	display: "Mona Sans",
	/** Hanken Grotesk: body text and names. */
	text: "Hanken Grotesk",
} as const;

/** The brand name as the wordmark sets it (brand kit: uppercase, wide). */
export const WORDMARK = "titan.tf";

/** The mark's box in the brand file's coordinates. */
export const MARK_VIEW_BOX = "170 28 740 1008";

/**
 * The Titan mark (a sword whose cross guard is the T) as a standalone SVG in
 * one colour. The `small` cut of logo.tsx: heavier lines, as the card shows
 * it at about 40 px.
 */
export function markSvg(color: string): string {
	const blade = [
		"M532.2 1024.5 451.2 910.8 484 355.8l48.3-11.7z",
		"M484 355.8 368.7 331.4l21.5-64.8c.7-2 2.5-3.4 4.6-3.4l142-4.7z",
		"M542.2 1024.5V344.1l48.3 11.7 32.8 555z",
		"m590.5 355.7-53.7-97.2 142.9 4.7c2.1.1 3.9 1.4 4.6 3.4l21.5 64.8z",
	];
	const guard = [
		"m613.3 912.6 129.3-23.7c1-.2 1.8-1.2 1.6-2.2l-51.4-420.4c-.1-1 .5-2 1.5-2.2l188-43.2c.9-.2 1.6-1 1.6-1.9V297.2c0-1.3-1.2-2.2-2.4-2l-175.7 36.1-115.3 24.4",
		"m456.7 910.8-119.3-21.9c-1-.2-1.8-1.2-1.6-2.2l51.4-420.4c.1-1-.5-2-1.5-2.2l-188-43.2c-.9-.2-1.6-1-1.6-1.9V297.2c0-1.3 1.2-2.2 2.4-2l175.7 36.1L484 355.8",
	];
	const paths = (list: string[]) =>
		list.map((d) => `<path d="${d}"/>`).join("");
	return [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MARK_VIEW_BOX}">`,
		`<g fill="${color}" stroke="${color}" stroke-linecap="round" stroke-linejoin="round" stroke-width="5">${paths(blade)}</g>`,
		`<g fill="none" stroke="${color}" stroke-linejoin="round" stroke-width="40">`,
		`<path d="M493.3 258.5v-144M581.3 258.5v-144" stroke-width="28"/>`,
		`<circle cx="536.8" cy="97.8" r="42.3"/>${paths(guard)}</g></svg>`,
	].join("");
}

export const svgDataUri = (svg: string) =>
	`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
