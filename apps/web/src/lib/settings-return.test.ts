import { describe, expect, test } from "bun:test";

import { settingsReturnPath } from "./settings-return";

describe("settingsReturnPath", () => {
	test("keeps the settings page that was asked for", () => {
		expect(settingsReturnPath("/settings")).toBe("/settings");
		expect(settingsReturnPath("/settings/connections")).toBe(
			"/settings/connections"
		);
		expect(settingsReturnPath("/settings/privacy?tab=1")).toBe(
			"/settings/privacy?tab=1"
		);
		expect(settingsReturnPath("/settings?x=1")).toBe("/settings?x=1");
	});

	test("anything else, or no header, returns to the settings home", () => {
		for (const other of [
			null,
			undefined,
			"",
			"/",
			"/settingsx",
			"/admin/settings",
			"//evil.example/settings",
			"https://evil.example/settings/connections",
		]) {
			expect(settingsReturnPath(other)).toBe("/settings");
		}
	});
});
