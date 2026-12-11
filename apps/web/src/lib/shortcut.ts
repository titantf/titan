const APPLE = /mac|iphone|ipad|ipod/iu;

/** Label for the ⌘K / Ctrl K palette shortcut on a platform string. */
export function shortcutLabel(platform: string): string {
	return APPLE.test(platform) ? "⌘K" : "Ctrl K";
}
