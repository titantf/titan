/// <reference types="bun" />
// native-theme-toggle-not-persisted: the choice survives a restart and
// "system" is reachable again.
import { describe, expect, test } from "bun:test";

import {
	backgroundFor,
	loadThemePreference,
	parseThemePreference,
	saveThemePreference,
	statusBarStyle,
	THEME_PREF_KEY,
	THEME_PREFERENCES,
	toggledPreference,
} from "./theme-pref";

function memoryStorage() {
	const map = new Map<string, string>();
	return {
		getItem: (key: string) => Promise.resolve(map.get(key) ?? null),
		map,
		setItem: (key: string, value: string) => {
			map.set(key, value);
			return Promise.resolve();
		},
	};
}

describe("theme preference", () => {
	test("offers System, Light and Dark", () => {
		expect([...THEME_PREFERENCES]).toEqual(["system", "light", "dark"]);
	});

	test("unknown or missing values follow the OS", () => {
		expect(parseThemePreference(null)).toBe("system");
		expect(parseThemePreference("sepia")).toBe("system");
		expect(parseThemePreference("dark")).toBe("dark");
		expect(parseThemePreference("light")).toBe("light");
	});

	test("a saved choice is restored on the next start", async () => {
		const storage = memoryStorage();
		expect(await loadThemePreference(storage)).toBe("system");
		await saveThemePreference(storage, "dark");
		expect(storage.map.get(THEME_PREF_KEY)).toBe("dark");
		expect(await loadThemePreference(storage)).toBe("dark");
		await saveThemePreference(storage, "system");
		expect(await loadThemePreference(storage)).toBe("system");
	});

	test("storage failures never throw", async () => {
		const broken = {
			getItem: () => Promise.reject(new Error("io")),
			setItem: () => Promise.reject(new Error("io")),
		};
		expect(await loadThemePreference(broken)).toBe("system");
		await saveThemePreference(broken, "dark");
	});

	test("status bar and window colours follow the in-app theme", () => {
		expect(statusBarStyle("dark")).toBe("light");
		expect(statusBarStyle("light")).toBe("dark");
		expect(backgroundFor("dark")).toBe("#000000");
		expect(backgroundFor("light")).toBe("#ffffff");
		expect(toggledPreference("light")).toBe("dark");
		expect(toggledPreference("dark")).toBe("light");
	});
});
