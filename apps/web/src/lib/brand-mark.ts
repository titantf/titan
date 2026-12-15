/**
 * The Titan mark's geometry: a sword whose cross guard is a T, the visible
 * layer of the brand file (`public/brand/logo.svg`, source `Titan 3/logo.svg`,
 * 1080 x 1080 artboard); nothing is redrawn. Plain data, so the React logo
 * (components/site/logo.tsx) and the proxy's plain-HTML status page
 * (lib/status-html.ts) draw the same mark.
 */

export const BLADE_PATHS = [
	"M532.2 1024.5 451.2 910.8 484 355.8l48.3-11.7z",
	"M484 355.8 368.7 331.4l21.5-64.8c.7-2 2.5-3.4 4.6-3.4l142-4.7z",
	"M542.2 1024.5V344.1l48.3 11.7 32.8 555z",
	"m590.5 355.7-53.7-97.2 142.9 4.7c2.1.1 3.9 1.4 4.6 3.4l21.5 64.8z",
] as const;
export const GRIP_PATH = "M493.3 258.5v-144M581.3 258.5v-144";
export const GUARD_PATHS = [
	"m613.3 912.6 129.3-23.7c1-.2 1.8-1.2 1.6-2.2l-51.4-420.4c-.1-1 .5-2 1.5-2.2l188-43.2c.9-.2 1.6-1 1.6-1.9V297.2c0-1.3-1.2-2.2-2.4-2l-175.7 36.1-115.3 24.4",
	"m456.7 910.8-119.3-21.9c-1-.2-1.8-1.2-1.6-2.2l51.4-420.4c.1-1-.5-2-1.5-2.2l-188-43.2c-.9-.2-1.6-1-1.6-1.9V297.2c0-1.3 1.2-2.2 2.4-2l175.7 36.1L484 355.8",
] as const;
export const GUARD_INNER_PATH =
	"m743.9 884.1-36.7-419.7M336.1 884.1l36.7-419.7";

/** The mark's box in the brand file's coordinates (for an `<svg viewBox>`). */
export const MARK_VIEW_BOX = "170 28 740 1008";

/**
 * The mark as an SVG string, the small cut (sizes under about 48px: heavier
 * lines, no inner guard line), in the current text colour. Decoration only:
 * the link around it carries the name.
 */
export function markSvg(className: string): string {
	const blade = BLADE_PATHS.map((d) => `<path d="${d}"/>`).join("");
	const guard = GUARD_PATHS.map((d) => `<path d="${d}"/>`).join("");
	return `<svg class="${className}" xmlns="http://www.w3.org/2000/svg" viewBox="${MARK_VIEW_BOX}" aria-hidden="true"><g fill="currentColor" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="5">${blade}</g><g fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="40"><path d="${GRIP_PATH}" stroke-width="28"/><circle cx="536.8" cy="97.8" r="42.3"/>${guard}</g></svg>`;
}
