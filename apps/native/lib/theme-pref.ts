// The user's theme choice (System / Light / Dark), persisted across restarts.
// Platform-free (bun-tested); the context applies it through uniwind.

export type ThemePreference = "system" | "light" | "dark";

export const THEME_PREFERENCES: readonly ThemePreference[] = [
	"system",
	"light",
	"dark",
];

export const THEME_PREF_KEY = "hype.theme";

export const THEME_LABEL: Record<ThemePreference, string> = {
	dark: "Dark",
	light: "Light",
	system: "System",
};

/** Stored value → preference (anything unknown or missing: follow the OS). */
export function parseThemePreference(raw: unknown): ThemePreference {
	return raw === "light" || raw === "dark" ? raw : "system";
}

/** Status bar icons that stay visible on the app's background. */
export const statusBarStyle = (resolved: string): "light" | "dark" =>
	resolved === "dark" ? "light" : "dark";

/** Window background behind the app (Android navigation, iOS overscroll). */
export const backgroundFor = (resolved: string): string =>
	resolved === "dark" ? "#000000" : "#ffffff";

/** The header toggle flips the theme on screen into an explicit choice. */
export const toggledPreference = (resolved: string): ThemePreference =>
	resolved === "light" ? "dark" : "light";

/** Minimal storage the preference needs (AsyncStorage, or a fake in tests). */
export interface PreferenceStorage {
	getItem: (key: string) => Promise<string | null>;
	setItem: (key: string, value: string) => Promise<void>;
}

export async function loadThemePreference(
	storage: PreferenceStorage
): Promise<ThemePreference> {
	try {
		return parseThemePreference(await storage.getItem(THEME_PREF_KEY));
	} catch {
		return "system";
	}
}

export async function saveThemePreference(
	storage: PreferenceStorage,
	preference: ThemePreference
): Promise<void> {
	try {
		await storage.setItem(THEME_PREF_KEY, preference);
	} catch {
		// Not persisted: the choice still applies for this session.
	}
}
