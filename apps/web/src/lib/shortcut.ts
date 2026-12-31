const APPLE = /mac|iphone|ipad|ipod/i;

/** Whether a platform string is Apple's, which has ⌘ where others have Ctrl. */
export const isApple = (platform: string): boolean => APPLE.test(platform);

/** Label for the ⌘K / Ctrl K palette shortcut on a platform string. */
export function shortcutLabel(platform: string): string {
	return isApple(platform) ? "⌘K" : "Ctrl K";
}

const LETTER = /^\p{L}$/u;
const LATIN = /^\p{Script=Latin}$/u;

/** What the shortcut reads of a keydown. */
interface Press {
	altKey: boolean;
	code?: string;
	ctrlKey: boolean;
	/** Missing on the keydown a browser sends when it fills a field in. */
	key?: string;
	metaKey: boolean;
	shiftKey: boolean;
}

/**
 * Whether a keydown is ⌘K / Ctrl K. A Russian or Greek layout has another
 * letter on that key ("л"), so there the key's place counts. Ctrl Shift K and
 * Ctrl Alt K are the browser's own, or somebody's letter.
 */
export function isSearchShortcut(press: Press): boolean {
	const { code, key = "" } = press;
	if (!(press.ctrlKey || press.metaKey) || press.altKey || press.shiftKey) {
		return false;
	}
	if (LETTER.test(key) && !LATIN.test(key)) {
		return code === "KeyK";
	}
	return key.toLowerCase() === "k";
}
