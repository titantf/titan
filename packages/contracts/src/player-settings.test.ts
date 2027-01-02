// The player settings list must stay consistent: every row can be shown,
// checked and stored without a special case per setting.
import { describe, expect, test } from "bun:test";

import {
	PLAYER_SETTING_DEFAULTS,
	PLAYER_SETTING_SECTIONS,
	PLAYER_SETTINGS,
	type PlayerSetting,
	playerSettingsFor,
} from "./player-settings";
import { SITE_CHOICE_KEYS } from "./site-choice-settings";

const LIST: readonly PlayerSetting[] = PLAYER_SETTINGS;

const inLimits = (setting: PlayerSetting): boolean => {
	switch (setting.type) {
		case "integer":
			return (
				setting.default >= setting.min &&
				setting.default <= setting.max &&
				(setting.default - setting.min) % setting.step === 0 &&
				setting.min % setting.step === 0
			);
		case "choice":
			return setting.options.some(({ value }) => value === setting.default);
		case "text":
			return setting.default.length <= setting.maxLength;
		default:
			return true;
	}
};

describe("player settings list", () => {
	test("keys are unique and every default is inside its own limits", () => {
		const keys = LIST.map((setting) => setting.key);
		expect(new Set(keys).size).toBe(keys.length);
		expect(Object.keys(PLAYER_SETTING_DEFAULTS).sort()).toEqual(
			[...keys].sort()
		);
		expect(LIST.filter((setting) => !inLimits(setting))).toEqual([]);
	});

	test("every setting has a section, a label and a place that uses it", () => {
		const sections = new Set<string>(
			PLAYER_SETTING_SECTIONS.map((section) => section.id)
		);
		for (const setting of LIST) {
			expect([setting.key, sections.has(setting.section)]).toEqual([
				setting.key,
				true,
			]);
			expect(setting.label.length).toBeGreaterThan(0);
			expect(setting.usedBy.length).toBeGreaterThan(0);
		}
	});

	test("the setting that did nothing in the game is gone (#3311)", () => {
		expect(LIST.map((setting) => setting.key)).not.toContain("helpMenu");
	});

	test("the titan.tf logo is a switch for everyone, on by default (#7081)", () => {
		expect(LIST.find(({ key }) => key === "logo")).toMatchObject({
			access: "everyone",
			default: true,
			label: "titan.tf logo",
			section: "hud",
		});
	});

	test("Snow/Fog is not a Christmas setting: it hides rain, leaves and fog too", () => {
		const snow = LIST.find(({ key }) => key === "snow");
		expect(snow).not.toHaveProperty("seasonal");
		expect(snow?.description).toContain("rain, leaves and fog");
		expect(snow?.description).not.toContain("Christmas");
	});

	test("choice values are unique, and the default is open to everyone", () => {
		for (const setting of LIST) {
			if (setting.type !== "choice") {
				continue;
			}
			const values = setting.options.map((option) => option.value);
			expect(new Set(values).size).toBe(values.length);
			const start = setting.options.find(
				(option) => option.value === setting.default
			);
			expect(start?.access ?? "everyone").toBe("everyone");
		}
	});

	test("a setting shown for another one's value names a real one", () => {
		for (const setting of LIST) {
			if (!setting.shownWhen) {
				continue;
			}
			const { key, value } = setting.shownWhen;
			const other = LIST.find((entry) => entry.key === key);
			expect(other?.section).toBe(setting.section);
			expect(
				other?.type === "choice"
					? other.options.some((option) => option.value === value)
					: typeof other?.default === typeof value
			).toBe(true);
		}
	});

	test("the side panel rotates only for a player who chose it, on Manual (#1413, #6868)", () => {
		expect(PLAYER_SETTING_DEFAULTS.sidePanel).toBe(1);
		expect(PLAYER_SETTING_DEFAULTS.panelMode).toBe(1);
		expect(LIST.find(({ key }) => key === "panelMode")).toMatchObject({
			needsStamp: true,
			shownWhen: { key: "sidePanel", value: 0 },
		});
		expect(PLAYER_SETTING_DEFAULTS.panelInterval).toBe(8);
		const interval = LIST.find(({ key }) => key === "panelInterval");
		expect(
			interval?.type === "choice" && interval.options.map(({ value }) => value)
		).toEqual([5, 8, 10, 15, 30]);
	});

	test("the choices of one browser are on the account, for the site alone (#668)", () => {
		for (const key of SITE_CHOICE_KEYS) {
			const setting = LIST.find((entry) => entry.key === key);
			expect(setting).toMatchObject({
				access: "everyone",
				section: "look",
				type: "boolean",
				usedBy: ["site"],
			});
			expect(setting?.description).not.toContain("this device");
		}
	});

	test("each surface gets only its own settings", () => {
		for (const surface of ["game", "launcher", "site"] as const) {
			const rows = playerSettingsFor(surface);
			expect(rows.length).toBeGreaterThan(0);
			expect(rows.every((row) => row.usedBy.includes(surface))).toBe(true);
		}
	});
});
