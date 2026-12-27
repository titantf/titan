// The day each of the launcher's settings went live (#2999): from its date a
// setting has its "New" mark, on its own row and on the way there, and loses
// it by itself: once the player saw it, or after 30 days. A setting that is
// added without a date fails setting-dates.test.ts.
//
// The dates are UTC days, of the release that first had the setting. What
// titan.tf has too is not listed again: it goes by the website's own date and
// is saved under the website's id, so seen there is seen here.
import { isNewAt, rowId } from "@hype/site/lib/new-badges/rules";
import { DATED_ROWS } from "@hype/site/lib/new-badges/setting-rows";

import {
	SETTINGS,
	type SettingKey,
	type SettingsGroup,
	settingAnchor,
} from "./settings-index";
import { type NavItem, SETTINGS_ID } from "./sidebar-items";

/** The rows titan.tf's settings have too: the id of the row's element there. */
export const SITE_ROWS = {
	lite: "setting-lite",
	notices: "setting-launcher-notifications",
	"notices-kinds": "notification-topics",
	"notices-quiet": "setting-launcher-quiet",
	"notices-text": "setting-message-text",
	"others-flair": "setting-othersFlair",
} as const satisfies Partial<Record<SettingKey, string>>;

/** The rows only the launcher has. */
const OWN_DATES = {
	"2026-12-17": ["seasonal-effects", "season-preview"],
	"2026-12-19": ["link-handler"],
	"2026-12-21": ["idle-mode"],
	"2026-12-25": ["chat-prefix"],
} as const satisfies Record<string, readonly SettingKey[]>;

/** TF2's settings (game-settings.ts), by their ids there. */
const GAME_DATES = {
	"2026-12-23": [
		"addUpDamage",
		"autoReload",
		"colourblind",
		"crosshair",
		"crosshairColour",
		"crosshairSize",
		"damageNumbers",
		"drawWeapon",
		"fastSwitch",
		"fov",
		"frameLimit",
		"graphics",
		"hitSound",
		"hitSoundKind",
		"hitVolume",
		"killSound",
		"killSoundKind",
		"killVolume",
		"leftHanded",
		"medicCalls",
		"medigunToggle",
		"network",
		"rawMouse",
		"rezoom",
		"showFps",
		"smallWeapons",
		"weaponFov",
		"weather",
	],
} as const satisfies Record<string, readonly string[]>;

export interface SettingMark {
	/** The id of an element its row always has. */
	anchor: string;
	/** What is saved once it was seen, so it never changes. */
	id: string;
	/** The setting: a key of `SETTINGS`, or TF2's setting. */
	of: string;
	/** The day it went live (UTC). */
	since: string;
}

const listOf = (dates: Readonly<Record<string, readonly string[]>>) =>
	Object.entries(dates).flatMap(([since, all]) =>
		all.map((of) => ({ of, since }))
	);

const SITE_DATES = new Map(
	DATED_ROWS.map(({ anchor, since }) => [anchor, since])
);

/** The marks of the Settings page. */
export const SETTING_MARKS: readonly SettingMark[] = [
	...Object.entries(SITE_ROWS).flatMap(([of, row]) => {
		const since = SITE_DATES.get(row);
		return since
			? [{ anchor: settingAnchor(of as SettingKey), id: rowId(row), of, since }]
			: [];
	}),
	...listOf(OWN_DATES).map(({ of, since }) => ({
		anchor: settingAnchor(of as SettingKey),
		id: `l-${of}`,
		of,
		since,
	})),
];

/** The id of the label of one of TF2's settings, on the Game settings page. */
export const gameLabelId = (id: string) => `game-setting-${id}-label`;

/** The marks of the Game settings page. */
export const GAME_MARKS: readonly SettingMark[] = listOf(GAME_DATES).map(
	({ of, since }) => ({
		anchor: gameLabelId(of),
		id: `g-${of.toLowerCase()}`,
		of,
		since,
	})
);

const idsBySetting = (marks: readonly SettingMark[]) =>
	new Map(marks.map(({ id, of }) => [of, id]));
const OF_SETTING = idsBySetting(SETTING_MARKS);
const OF_GAME = idsBySetting(GAME_MARKS);

/** The id of the mark of a row of the Settings page, if it has a date. */
export const markOfSetting = (key: SettingKey) => OF_SETTING.get(key);

/** The same for one of TF2's settings. */
export const markOfGameSetting = (id: string) => OF_GAME.get(id);

/** The marks in one section of the Settings page. */
export const marksInGroup = (group: SettingsGroup): string[] =>
	SETTING_MARKS.flatMap(({ id, of }) =>
		SETTINGS[of as SettingKey].group === group ? [id] : []
	);

/** What is new at `now` for a player who is here since `start` (rules.ts). */
export const newMarksAt = (start: number, now: number): string[] =>
	[...SETTING_MARKS, ...GAME_MARKS]
		.filter(({ since }) => isNewAt(since, start, now))
		.map(({ id }) => id);

/** What a menu row leads to: a page with new settings, or only the way there. */
export type Way = "inside" | "itself";

const has = (marks: readonly SettingMark[], fresh: ReadonlySet<string>) =>
	marks.some(({ id }) => fresh.has(id));

/**
 * What is new behind a row of the sidebar or the account menu: the word is for
 * Settings, a dot for Downloads (Game settings is in it) and for a row that
 * has one of them under it.
 */
export function wayTo(item: NavItem, fresh: ReadonlySet<string>): Way | null {
	if (item.id === SETTINGS_ID && has(SETTING_MARKS, fresh)) {
		return "itself";
	}
	const inside =
		(item.id === "downloads" && has(GAME_MARKS, fresh)) ||
		(item.children ?? []).some((child) => wayTo(child, fresh) !== null);
	return inside ? "inside" : null;
}
