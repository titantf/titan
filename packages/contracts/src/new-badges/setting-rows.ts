// The day each setting went live, by the page that shows it and the element id
// of its row (or of its card): the shared list has its dates in
// `../setting-dates.ts`, the rows a settings page draws itself have theirs here.
// A row that is added without a date fails dates.test.ts of apps/web. The rows
// the phone app shows too are listed in apps/native/lib/new-marks.ts.
import type { SettingSectionId } from "../player-setting-types";
import type { PlayerSettingKey } from "../player-settings";
import { settingDates } from "../setting-dates";

/** The rows the pages draw themselves. */
const OWN_ROWS = {
	"/settings/connections": {
		"2026-12-24": ["setting-discord-messages", "your-apps", "connected-apps"],
		"2026-12-25": ["setting-discord-chat"],
	},
	"/settings/customization": { "2026-12-23": ["setting-lite"] },
	"/settings/general": {
		"2026-12-17": ["setting-timezone"],
		"2026-12-20": ["setting-event-reminders"],
		"2026-12-21": [
			"setting-featured-stats",
			"setting-email-digest",
			"email-types",
		],
		"2026-12-22": ["setting-avatar"],
		"2026-12-23": [
			"setting-browser-notifications",
			"setting-launcher-notifications",
			"setting-launcher-quiet",
			"setting-phone-notifications",
			"notification-topics",
			"setting-message-text",
			"whats-new",
		],
		"2026-12-24": [
			"setting-storm-reminders",
			"setting-new-votes",
			"setting-vote-results",
			"setting-age",
		],
		"2026-12-29": ["setting-wishlist-sale", "setting-wishlist-back"],
		"2026-12-31": ["setting-guild-giveaways"],
	},
	"/settings/privacy": { "2026-12-21": ["blocked-players"] },
} as const satisfies Record<string, Record<string, readonly string[]>>;

const IN_LOADOUT = "/loadout/website";

/** The page of a section's settings; every other section is on the Game page. */
const PAGE_OF: Partial<Record<SettingSectionId, string>> = {
	badges: "/settings/privacy",
	feed: "/settings/privacy",
	look: "/settings/customization",
	plus: IN_LOADOUT,
	privacy: "/settings/privacy",
	trading: "/settings/privacy",
};

/** Off their section's page. `null`: only staff have the row, so no menu leads to it. */
const PAGE_OF_ONE: Partial<Record<PlayerSettingKey, string | null>> = {
	hideAdminLevel: null,
	undercover: null,
	walletLeather: IN_LOADOUT,
};

export interface DatedRow {
	/** The id of the row's element, or of its card. */
	anchor: string;
	/** The page that shows it, which the marks on the way lead to. */
	at?: string;
	/** The day it went live. */
	since: string;
}

export const DATED_ROWS: readonly DatedRow[] = [
	...Object.entries(OWN_ROWS).flatMap(([at, days]) =>
		Object.entries(days as Record<string, readonly string[]>).flatMap(
			([since, anchors]) => anchors.map((anchor) => ({ anchor, at, since }))
		)
	),
	...settingDates().map(({ key, section, since }) => {
		const one = PAGE_OF_ONE[key];
		return {
			anchor: `setting-${key}`,
			at:
				one === null
					? undefined
					: (one ?? PAGE_OF[section] ?? "/settings/game"),
			since,
		};
	}),
];
