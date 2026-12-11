/**
 * Colours of the globe maps (MapLibre paints with plain colours, not the
 * site's oklch tokens). Titan blue for players, deeper where there are more;
 * the sea and empty land stay quiet so the colour means something.
 */
export interface GlobePalette {
	/** Country edges. */
	border: string;
	/** The most players. */
	high: string;
	/** A country under the pointer. */
	hover: string;
	/** Land with no players. */
	land: string;
	/** The fewest players (still more than none). */
	low: string;
	/** The globe's sea. */
	sea: string;
}

export const GLOBE_DARK: GlobePalette = {
	border: "#0d1117",
	high: "#6cc0ff",
	hover: "#ffffff",
	land: "#26303c",
	low: "#1d4a80",
	sea: "#121820",
};

export const GLOBE_LIGHT: GlobePalette = {
	border: "#f7f9fc",
	high: "#173f86",
	hover: "#0b1220",
	land: "#d2d9e2",
	low: "#9cc2ec",
	sea: "#e8edf3",
};

export const isDarkPage = () =>
	typeof document !== "undefined" &&
	document.documentElement.classList.contains("dark");

export const globePalette = () => (isDarkPage() ? GLOBE_DARK : GLOBE_LIGHT);

/**
 * How deep a country's colour is, 0 to 1: a square-root scale like the old
 * map, so a country with a few players still shows next to one with many.
 * 0 means no players (empty land colour).
 */
export function shade(count: number, max: number): number {
	if (!(count > 0 && max > 0)) {
		return 0;
	}
	return Math.min(1, 0.12 + 0.88 * Math.sqrt(count / max));
}
