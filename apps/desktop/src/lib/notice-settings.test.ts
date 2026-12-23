/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	type NoticeSettings,
	noticeRowShown,
	noticesHere,
	noticesOn,
	withNoticePatch,
} from "./notice-settings";
import { CATEGORY_ORDER, categoryOf } from "./notification-categories";
import { SETTINGS, type SettingKey } from "./settings-index";

const settings: NoticeSettings = {
	available: true,
	blocked: false,
	categories: { forum: true, trading: true },
	launcher: true,
	quietInGame: true,
	showPrivateText: false,
};

const rows = (Object.keys(SETTINGS) as SettingKey[]).filter(
	(key) => SETTINGS[key].group === "Notifications"
);
const shown = (now: NoticeSettings | undefined, here: boolean | null) =>
	rows.filter((key) => noticeRowShown(key, now, here));

describe("Settings > Notifications", () => {
	test("nothing while signed out or when titan.tf can't do it", () => {
		expect(shown(undefined, null)).toEqual([]);
		expect(shown({ ...settings, available: false }, null)).toEqual([]);
	});

	test("off, only the switch itself is left", () => {
		expect(shown(settings, null)).toEqual(rows);
		expect(shown({ ...settings, launcher: false }, null)).toEqual(["notices"]);
	});

	test("a portable launcher has a switch of its own", () => {
		expect(noticesHere(false, true)).toBeNull();
		expect(noticesHere(true, undefined)).toBe(false);
		expect(noticesOn(settings, true)).toBe(true);
		expect(noticesOn(settings, false)).toBe(false);
		expect(noticesOn({ ...settings, launcher: false }, true)).toBe(false);
		expect(shown(settings, false)).toEqual(["notices"]);
	});

	test("rows of other sections are not its business", () => {
		expect(noticeRowShown("theme", undefined, null)).toBe(true);
	});

	test("a change shows at once and leaves the rest alone", () => {
		const next = withNoticePatch(settings, { categories: { forum: false } });
		expect(next).toEqual({
			...settings,
			categories: { forum: false, trading: true },
		});
		expect(withNoticePatch(settings, undefined)).toEqual(settings);
	});

	test("every category has a name of its own", () => {
		const names = CATEGORY_ORDER.map((key) => categoryOf(key).label);
		expect(new Set(names).size).toBe(CATEGORY_ORDER.length);
	});
});
