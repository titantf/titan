import { describe, expect, test } from "bun:test";

import { PLAYER_SETTINGS } from "./player-settings";
import { settingDates } from "./setting-dates";

/**
 * The settings from before 17 December 2026, when dates began (titan#2914).
 * Closed: a new setting never goes here, it gets its date in setting-dates.ts.
 */
const FROM_BEFORE = new Set(
	`thirdPerson pyroVision hideEffects helpMenu snow targetHud targetHudSpawn
	levelHud levelHudAnimation levelHudPercent logo dropXp dropGems dropLucky
	questNotifications challengeNotifications missionProgress jobProgress
	spectators supplyFaucets reanimators missionStats jobStats globalChat
	hideChat botChat chatBubbles tips chatPrefix shortChatPrefix
	itemNotifications connectNotifications unreadNotifications
	roundNotifications waveNotifications levelUpNotifications tankNotifications
	missions loadoutPreset autoConvert reloadConsumable mute volume radioVolume
	customTitle customTitleColor nameColor trailType trailColor targetHudColor
	appearance accent navbar navbarIntensity navbarInverse fullWidth
	privateProfile privateInventory autoUpdateContent launchOptions navDock
	quietLook`.split(/\s+/)
);

const DAY = /^\d{4}-\d{2}-\d{2}$/;

describe("the day a setting went live", () => {
	const dates = settingDates();

	test("every setting has one: add a new setting to setting-dates.ts", () => {
		const dated = new Set<string>(dates.map(({ key }) => key));
		const missing = PLAYER_SETTINGS.map(({ key }) => key).filter(
			(key) => !(dated.has(key) || FROM_BEFORE.has(key))
		);
		expect(missing).toEqual([]);
	});

	test("each once, in its own section, as a real day", () => {
		const sections = new Map<string, string>(
			PLAYER_SETTINGS.map(({ key, section }) => [key, section])
		);
		expect(new Set(dates.map(({ key }) => key)).size).toBe(dates.length);
		for (const { key, section, since } of dates) {
			expect([key, sections.get(key)]).toEqual([key, section]);
			expect(FROM_BEFORE.has(key)).toBe(false);
			expect(since).toMatch(DAY);
			expect(new Date(since).toISOString().slice(0, 10)).toBe(since);
		}
	});
});
