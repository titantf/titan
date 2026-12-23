// Every row of the Settings page (pages/settings.tsx) with its name, what it
// does and its section, for the search at the top of the page. The page reads
// its labels and fixed descriptions from here, so the search never names a
// row differently from the page. Same matching as titan.tf's settings search
// (apps/web/src/lib/settings-index.ts): every word must appear in the name,
// the description, the section or the extra search words.

export type SettingsGroup = "App" | "Downloads" | "Game" | "Notifications";

export interface SettingInfo {
	/** What the row does; also its description on the page unless it shows live state. */
	description: string;
	group: SettingsGroup;
	label: string;
	/** Other words people search for, matched but never shown. */
	words?: string;
}

export const SETTINGS = {
	"tf2-folder": {
		description:
			"Where TF2 is installed. Found through Steam, or a folder you choose.",
		group: "Game",
		label: "Team Fortress 2 folder",
		words: "path location steam library directory install",
	},
	"tf2-install": {
		description:
			"TF2 is installed more than once. Downloads, Play and Connect use this one.",
		group: "Game",
		label: "Which TF2",
		words: "bottle crossover whisky folder copy",
	},
	"launch-options": {
		description: "Passed to TF2 when you press Play here or in the tray.",
		group: "Game",
		label: "Launch options",
		words: "arguments command line novid",
	},
	"idle-mode": {
		description:
			"Runs TF2 text-only on a Titan server you pick: no picture and no sound, so it needs far less CPU, memory and graphics. Steam item drops don't happen in text mode (Valve, 2013), and Titan counts you as AFK.",
		group: "Game",
		label: "Idle mode",
		words: "afk textmode headless console low resources background server join",
	},
	"auto-update": {
		description: "Keep Titan packs up to date whenever TF2 is closed.",
		group: "Downloads",
		label: "Auto-update content",
		words: "packs automatic startup",
	},
	concurrency: {
		description: "How many files download at once, 1 to 16.",
		group: "Downloads",
		label: "Download concurrency",
		words: "parallel speed simultaneous",
	},
	notices: {
		description:
			"New notifications pop up in Windows, also while the launcher is minimized. A click opens the page here.",
		group: "Notifications",
		label: "Windows notifications",
		words: "toast popup alert desktop bell",
	},
	"notices-quiet": {
		description:
			"Nothing pops up until you close TF2. The bell keeps what you missed.",
		group: "Notifications",
		label: "Quiet while a game runs",
		words: "silent mute do not disturb playing",
	},
	"notices-text": {
		description:
			"Show what somebody wrote to you. Off, notifications only say who wrote. Your browser follows this too.",
		group: "Notifications",
		label: "Show message text",
		words: "private privacy hide preview quote",
	},
	"notices-kinds": {
		description:
			"Turn off one kind of notification. Your browser and the phone app follow these too; the bell keeps everything.",
		group: "Notifications",
		label: "About what",
		words:
			"category trading market items forum activity arcade store team support",
	},
	theme: {
		description: "Light, dark or the same as your system.",
		group: "App",
		label: "Theme",
		words: "appearance mode colour color",
	},
	"close-to-tray": {
		description: "Closing the window keeps Titan Launcher in the system tray.",
		group: "App",
		label: "Close to tray",
		words: "minimise minimize background window",
	},
	"link-handler": {
		description:
			"Lets titan-desktop:// links from titan.tf open this portable launcher. Off, it leaves nothing in the registry.",
		group: "App",
		label: "Open launcher links",
		words: "portable usb protocol deep link",
	},
	sidebar: {
		description:
			"Reorder the pages in the sidebar or hide the ones you don't use.",
		group: "App",
		label: "Sidebar",
		words: "customise customize navigation menu pages",
	},
	"others-flair": {
		description:
			"Off: hats, frames, backdrops and streak fire of other players are not drawn. Yours still show to you.",
		group: "App",
		label: "Show other players' flair",
		words: "avatar cosmetics hide",
	},
	"seasonal-effects": {
		description:
			"Snow at Christmas and more on other holidays, falling in the title bar.",
		group: "App",
		label: "Seasonal effects",
		words: "holiday snow animation christmas halloween",
	},
	"season-preview": {
		description: "Shows a season in the title bar for a few seconds.",
		group: "App",
		label: "Preview a season",
		words: "holiday snow animation",
	},
	updates: {
		description:
			"Check for a new version of Titan Launcher and restart to install it.",
		group: "App",
		label: "Updates",
		words: "upgrade version release",
	},
	logs: {
		description: "Opens the folder with Titan Launcher's log files.",
		group: "App",
		label: "Logs",
		words: "debug problem report folder",
	},
	licenses: {
		description: "Third-party software included in this app and its licenses.",
		group: "App",
		label: "Open-source licenses",
		words: "licences notices credits",
	},
	quit: {
		description: "Stops downloads and removes the tray icon.",
		group: "App",
		label: "Quit Titan Launcher",
		words: "exit close",
	},
} as const satisfies Record<string, SettingInfo>;

export type SettingKey = keyof typeof SETTINGS;

/** The id of a setting's row, which the search scrolls to. */
export const settingAnchor = (key: SettingKey): string => `setting-${key}`;

/** Start and end of a matched part of a text. */
export type Range = readonly [number, number];

export interface SettingsMatch {
	description: Range[];
	key: SettingKey;
	label: Range[];
}

export interface SettingsResultGroup {
	matches: SettingsMatch[];
	title: SettingsGroup;
}

const SPACES = /\s+/u;

export const queryWords = (query: string): string[] =>
	query.toLowerCase().split(SPACES).filter(Boolean);

/** Where the words appear in a text, overlaps merged, in order. */
export function rangesOf(text: string, words: readonly string[]): Range[] {
	const lower = text.toLowerCase();
	const found: [number, number][] = [];
	for (const word of words) {
		let at = lower.indexOf(word);
		while (at !== -1) {
			found.push([at, at + word.length]);
			at = lower.indexOf(word, at + word.length);
		}
	}
	found.sort((a, b) => a[0] - b[0]);
	const merged: [number, number][] = [];
	for (const range of found) {
		const last = merged.at(-1);
		if (last && range[0] <= last[1]) {
			last[1] = Math.max(last[1], range[1]);
		} else {
			merged.push([range[0], range[1]]);
		}
	}
	return merged;
}

/**
 * The rows every word of the query appears in, by section in page order;
 * within a section, rows whose name matches come first. `shown` leaves out
 * rows the page does not show right now (Which TF2 with one install).
 */
export function searchSettings(
	query: string,
	shown: (key: SettingKey) => boolean = () => true
): SettingsResultGroup[] {
	const words = queryWords(query);
	if (words.length === 0) {
		return [];
	}
	const groups = new Map<SettingsGroup, SettingsMatch[]>();
	for (const key of Object.keys(SETTINGS) as SettingKey[]) {
		const entry: SettingInfo = SETTINGS[key];
		const text =
			`${entry.label}\n${entry.description}\n${entry.group}\n${entry.words ?? ""}`.toLowerCase();
		if (!(shown(key) && words.every((word) => text.includes(word)))) {
			continue;
		}
		const matches = groups.get(entry.group) ?? [];
		matches.push({
			description: rangesOf(entry.description, words),
			key,
			label: rangesOf(entry.label, words),
		});
		groups.set(entry.group, matches);
	}
	return [...groups].map(([title, matches]) => ({
		matches: matches
			.map((match, index) => ({ index, match }))
			.sort(
				(a, b) =>
					Number(b.match.label.length > 0) - Number(a.match.label.length > 0) ||
					a.index - b.index
			)
			.map(({ match }) => match),
		title,
	}));
}
