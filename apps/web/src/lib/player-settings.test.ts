/// <reference types="bun" />

// The settings pages draw their rows from the shared list
// (@hype/contracts/player-settings). These fail when the list gets a setting
// no page shows, or when a name or value kept in the look files (they are
// loaded on every page, the list is not) no longer matches it.

import { describe, expect, test } from "bun:test";
import { PLAYER_SETTINGS } from "@hype/contracts/player-settings";

import { ACCENTS, accentToAccount } from "@/lib/accent";
import { NAVBAR_COLOURS, NAVBAR_SHADES } from "@/lib/navbar";
import { MODES } from "./mode";
import {
	gameSections,
	isOffered,
	lockReason,
	optionLabel,
	patchOf,
	sentenceLabel,
	settingOf,
	settingsIn,
} from "./player-settings";

interface Named {
	label: string;
	value: number | string;
}

/** Only the name and value of each, in plain types. */
const named = (options: readonly Named[]): Named[] =>
	options.map(({ label, value }) => ({ label, value }));

const optionsOf = (key: Parameters<typeof settingOf>[0]) => {
	const setting = settingOf(key);
	if (setting.type !== "choice") {
		throw new Error(`${key} is not a choice`);
	}
	return setting.options;
};

describe("every setting of the list is on a page", () => {
	test("Game, Titan+, Customization and Privacy cover it once each", () => {
		const shown = [
			...gameSections().flatMap(({ settings }) => settings),
			...settingsIn("launcher"),
			...settingsIn("plus"),
			...settingsIn("look"),
			...settingsIn("privacy"),
			...settingsIn("feed"),
			...settingsIn("badges"),
		].map(({ key }) => key);
		expect(shown.toSorted()).toEqual(
			PLAYER_SETTINGS.map(({ key }) => key).toSorted()
		);
	});

	test("the Game page leaves Titan+ extras to their own page", () => {
		expect(gameSections().map(({ id }) => id)).not.toContain("plus");
	});
});

describe("names", () => {
	test("are written as a sentence, with HUD and XP as they are", () => {
		expect(sentenceLabel("Custom Title Colour")).toBe("Custom title colour");
		expect(sentenceLabel("Target Hud Colour")).toBe("Target HUD colour");
		expect(sentenceLabel("Private Profile")).toBe("Private profile");
		expect(sentenceLabel("XP")).toBe("XP");
	});

	test("an option has the list's name, else its value", () => {
		expect(optionLabel("navbar", "blue")).toBe("Cobalt");
		expect(optionLabel("navbarIntensity", 600)).toBe("600");
	});

	test("a lock says what is needed", () => {
		expect(lockReason("plus")).toBe("Needs Titan+");
		expect(lockReason("mod")).toBe("Staff only");
		expect(lockReason()).toBe("Not available");
	});
});

test("the rotation interval is offered only while the side panel rotates", () => {
	const interval = settingOf("panelInterval");
	expect(isOffered(interval, { panelMode: 0 })).toBe(true);
	expect(isOffered(interval, { panelMode: 1 })).toBe(false);
	expect(isOffered(settingOf("panelMode"), { panelMode: 1 })).toBe(true);
});

test("a change holds its one key", () => {
	expect(patchOf("volume", 40)).toEqual({ volume: 40 });
});

describe("the look files match the list", () => {
	test("accents", () => {
		expect(
			named(
				ACCENTS.map(({ id, name }) => ({
					label: name,
					value: accentToAccount(id),
				}))
			)
		).toEqual(named(optionsOf("accent")));
	});

	test("appearance modes", () => {
		expect(named(MODES.map(({ id, label }) => ({ label, value: id })))).toEqual(
			named(optionsOf("appearance"))
		);
	});

	test("navigation colours and their shades", () => {
		// The picker has its own order: the old site's palette.
		expect(["grey", ...NAVBAR_COLOURS.map(({ id }) => id)].toSorted()).toEqual(
			optionsOf("navbar")
				.map(({ value }) => String(value))
				.toSorted()
		);
		const shade = settingOf("navbarIntensity");
		if (shade.type !== "integer") {
			throw new Error("navbarIntensity is not a number");
		}
		expect(NAVBAR_SHADES[0]).toBe(shade.min as 100);
		expect(NAVBAR_SHADES.at(-1)).toBe(shade.max as 800);
		expect(NAVBAR_SHADES).toHaveLength(
			(shade.max - shade.min) / shade.step + 1
		);
	});
});
