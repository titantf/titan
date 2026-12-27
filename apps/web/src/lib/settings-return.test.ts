import { describe, expect, test } from "bun:test";

import { sectionReturnPath, settingsReturnPath } from "./settings-return";

describe("sectionReturnPath", () => {
	const back = (requested: string | null) =>
		sectionReturnPath(requested, "/notifications");

	test("keeps the filters of the page that was asked for", () => {
		expect(back("/notifications?unread=1&category=trades")).toBe(
			"/notifications?unread=1&category=trades"
		);
		expect(back("/notifications")).toBe("/notifications");
	});

	test("any other address returns to the section's home", () => {
		for (const other of [null, "/", "/notificationsx", "//evil.example"]) {
			expect(back(other)).toBe("/notifications");
		}
	});
});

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
