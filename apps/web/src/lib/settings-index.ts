/**
 * Every setting on the settings pages, for the search at their top: the
 * shared list of player settings (`@hype/contracts/player-settings`) as each
 * page shows it, plus the rows a page draws itself. React-free.
 */
import type { PlayerSettingKey } from "@hype/contracts/player-settings";

import {
	gameSections,
	type ListedSetting,
	sentenceLabel,
	settingOf,
	settingsIn,
} from "./player-settings";
import { DEVICE_ROWS } from "./settings-device-rows";
import {
	EMAIL_ROWS,
	NEWS_ROWS,
	NOTIFICATION_ROWS,
	type SettingsRow,
} from "./settings-notification-rows";

export type SettingsTabId =
	| "connections"
	| "customization"
	| "data"
	| "game"
	| "general"
	| "privacy"
	| "security"
	| "sessions";

/** The tabs as the settings menu names them, in its order. */
export const SETTINGS_TAB_TITLES: Record<SettingsTabId, string> = {
	general: "General",
	privacy: "Privacy",
	customization: "Customization",
	game: "Game",
	security: "Security",
	sessions: "Sessions",
	connections: "Connections",
	data: "Your data",
};

export interface SettingsEntry extends SettingsRow {
	card?: string;
	/** The card it sits in. */
	group: string;
	tab: SettingsTabId;
}

/** The id of a shared-list setting's row, for the search to jump to. */
export const settingAnchor = (key: string): string => `setting-${key}`;

/** What a switch does, where the shared list says only its name. */
export const SETTING_NOTES: Partial<Record<PlayerSettingKey, string>> = {
	fullWidth:
		"Pages use the whole width of the window instead of a centred column.",
	privateContracts:
		"Only you and moderators can see the Contracts tab of your profile.",
	privateInventory:
		"Only you and moderators can see your inventory and collection. Item history and the drops feed show you as a private player, and you cannot receive trade offers.",
	privateProfile: "Only you and moderators can see your profile.",
	walletLeather:
		"The leather of your wallet, opened from the balances in the menu and shown on Gems.",
};

/**
 * Look settings shown in the Loadout's Website part, not in Settings: they
 * choose among things you own.
 */
export const LOADOUT_LOOK: readonly PlayerSettingKey[] = ["walletLeather"];

/** The look settings drawn by a picker of their own. */
export const PICKED_LOOK: readonly PlayerSettingKey[] = [
	"accent",
	"appearance",
	"navbar",
	"navbarIntensity",
	"navbarInverse",
];

/** The look settings the Theme card lists as plain rows. */
export const themeRows = (settings: readonly ListedSetting[]) =>
	settings.filter(
		({ key }) => !(PICKED_LOOK.includes(key) || LOADOUT_LOOK.includes(key))
	);

const listed = (
	tab: SettingsTabId,
	group: string,
	cardId: string | undefined,
	settings: readonly ListedSetting[],
	name: (label: string) => string = (label) => label
): SettingsEntry[] =>
	settings.map((setting) => ({
		anchor: settingAnchor(setting.key),
		card: cardId,
		description: SETTING_NOTES[setting.key] ?? setting.description,
		group,
		label: name(setting.label),
		tab,
	}));

const card = (
	tab: SettingsTabId,
	group: string,
	id: string | undefined,
	rows: readonly SettingsRow[]
): SettingsEntry[] => rows.map((row) => ({ ...row, card: id, group, tab }));

function build(): SettingsEntry[] {
	const look = settingsIn("look", "site");
	return [
		...card("general", "Profile", "profile", [
			{
				anchor: "setting-avatar",
				description:
					"Your Steam picture, or your own 3D character on the backdrop you wear.",
				label: "Avatar",
			},
			{ anchor: "username", label: "Username" },
			{ anchor: "email", label: "Email" },
			{ anchor: "status", label: "Status" },
			{ anchor: "bio", label: "Biography" },
			{
				anchor: "setting-user-id",
				description:
					"Accounts imported from titan.tf keep their public numeric ID.",
				label: "User ID",
			},
		]),
		...card("general", "Titan+ profile", "plus-profile", [
			{
				anchor: "setting-plus-url",
				description:
					"A short address for your profile, like titan.tf/p/yourname.",
				label: "Profile URL",
			},
			{
				anchor: "setting-plus-banner",
				description: "The picture across the top of your profile.",
				label: "Profile banner",
			},
		]),
		...listed(
			"general",
			"Titan+ profile",
			"plus-profile",
			settingsIn("plus", "site").filter(
				({ usedBy }) => !usedBy.includes("game")
			),
			sentenceLabel
		),
		...card("general", "Featured stats", "featured-stats", [
			{
				anchor: "setting-featured-stats",
				description: "Up to six stats next to your name on your profile.",
				label: "Stats on your profile",
			},
		]),
		...card("general", "Email", "email-settings", EMAIL_ROWS),
		...card("general", "Notifications", "notifications", NOTIFICATION_ROWS),
		...card("general", "What's new", "whats-new", NEWS_ROWS),
		...card("general", "Birthday", "birthday", [
			{
				anchor: "setting-birthday",
				description: "Day and month only, never the year.",
				label: "Your birthday",
			},
			{
				anchor: "setting-birthday-day",
				description: "Your name gets a birthday badge here and in game chat.",
				label: "On the day",
			},
		]),
		...card("general", "Age", "age", [
			{ anchor: "setting-age", label: "18 or older" },
		]),
		...card("general", "Preferences", "preferences", [
			{
				anchor: "setting-timezone",
				description:
					"Auto follows your browser. Every time on the site shows in this zone.",
				label: "Timezone",
			},
		]),
		...card("general", "Steam", "steam", [
			{ description: "Your display name comes from Steam.", label: "Name" },
			{ label: "SteamID" },
			{ label: "SteamID3" },
			{ label: "SteamID64" },
		]),
		...card("privacy", "Trading", "trading", [
			{
				anchor: "steam-trade-url",
				description: "Used for trade offers on the site and the gems exchange.",
				label: "Steam trade URL",
			},
			{
				anchor: "setting-titan-trade-url",
				description: "Anyone with this link can send you Titan trade offers.",
				label: "Titan trade URL",
			},
			{ anchor: "setting-open-gifts", label: "Let anyone send me gifts" },
		]),
		...listed("privacy", "Trading", "trading", settingsIn("trading")),
		...listed(
			"privacy",
			"Website",
			"website",
			settingsIn("privacy"),
			sentenceLabel
		),
		...card("privacy", "Website", "website", [
			{
				description: "Devices that are signed in to your account.",
				label: "Sessions",
			},
		]),
		...listed(
			"privacy",
			"Activity feed",
			"feed",
			settingsIn("feed"),
			sentenceLabel
		),
		// The staff rows show to staff only; search finds the one anyone may use.
		...listed(
			"privacy",
			"Badges",
			"badges",
			settingsIn("badges").filter(({ access }) => access === "everyone"),
			sentenceLabel
		),
		...card("privacy", "Blocked players", "blocked-players", [
			{
				description:
					"Players you blocked: they can't follow, reply to, mention, gift or trade with you. Unblock them here.",
				label: "Blocked players",
			},
		]),
		...card("customization", "Theme", "theme", [
			{
				anchor: settingAnchor("accent"),
				description: "Buttons, links, badges and highlights.",
				label: sentenceLabel(settingOf("accent").label),
			},
			{
				anchor: settingAnchor("appearance"),
				description:
					"Dark is a soft graphite. Lights out is pure black, best on OLED screens. Navy is a deep dark blue. Classic Titan is the blue slate of the old site.",
				label: sentenceLabel(settingOf("appearance").label),
			},
			{
				anchor: settingAnchor("navbar"),
				description:
					"The menu down the side, and the bar at the bottom on a phone.",
				label: "Navigation bar",
			},
			{
				// Drawn once a colour is picked, so both jump to the colours.
				anchor: settingAnchor("navbar"),
				description: "The navigation bar's colour, lighter or darker.",
				label: "Shade",
			},
			{
				anchor: settingAnchor("navbar"),
				description:
					"Keep the bar the page's own colour and paint its words and icons in this colour instead.",
				label: "Inverse",
			},
			{
				anchor: "setting-menu",
				description:
					"Put the menu in your own order and hide the pages you do not use.",
				label: "Menu",
			},
		]),
		...listed(
			"customization",
			"Theme",
			"theme",
			themeRows(look),
			sentenceLabel
		),
		...card("customization", "Theme", "theme", DEVICE_ROWS),
		...gameSections().flatMap((section) =>
			listed("game", section.title, section.id, section.settings)
		),
		...listed("game", "Launcher", "launcher", settingsIn("launcher")),
		...card("security", "Security", undefined, [
			{
				description: "A second step after Steam for staff accounts.",
				label: "Two-step sign-in",
			},
		]),
		...card("security", "Authenticator app", "authenticator-app", [
			{
				description: "The app on your phone that shows your codes.",
				label: "Authenticator app",
			},
		]),
		...card("security", "Passkeys", "passkeys", [
			{
				description: "Your fingerprint, face or device PIN, or a security key.",
				label: "Passkeys",
			},
		]),
		...card("security", "Recovery codes", "recovery-codes", [
			{
				description: "For when you lose your phone and your passkeys.",
				label: "Recovery codes",
			},
		]),
		...card("sessions", "Sessions", undefined, [
			{
				description: "Devices signed in to your account. Sign out the others.",
				label: "Sessions",
			},
		]),
		...card("connections", "Connections", undefined, [
			{
				description:
					"Accounts linked to your titan.tf profile, sites you signed in to with Titan, and your own apps.",
				label: "Connections",
			},
			{
				anchor: "setting-discord-messages",
				description: "Guild invites from the bot, once Discord is linked.",
				label: "Titan may message me on Discord",
			},
			{
				anchor: "setting-discord-chat",
				description:
					"On what you write in our Discord chat channel, once Discord is linked.",
				label: "Show me as my Titan player in chat",
			},
		]),
		...card("connections", "Connected apps", "connected-apps", [
			{
				description: "Other sites and apps you signed in to with Titan.",
				label: "Connected apps",
			},
		]),
		...card("connections", "Your apps", "your-apps", [
			{
				description:
					"For developers: let players sign in to your site with Titan, and read the public API.",
				label: "Your apps",
			},
		]),
		...card("data", "Your data", undefined, [
			{
				description: "Download a JSON file of the data Titan holds about you.",
				label: "Export my data",
			},
			{
				description: "Remove your profile, inventory and settings for good.",
				label: "Delete my account",
			},
		]),
	];
}

let all: SettingsEntry[] | null = null;
let forPlayers: SettingsEntry[] | null = null;

/**
 * Every entry the viewer can open, in page order (built on first use). Only
 * staff accounts have the Security tab.
 */
export const settingsEntries = (staff = false): SettingsEntry[] => {
	all ??= build();
	forPlayers ??= all.filter(({ tab }) => tab !== "security");
	return staff ? all : forPlayers;
};

/** Where an entry is: its tab, and the row (or card) on it. */
export function entryHref({ anchor, card: cardId, tab }: SettingsEntry) {
	const target = anchor ?? cardId;
	return `/settings/${tab}${target ? `#${target}` : ""}`;
}

/** The heading over an entry's results: "Game · Sounds", or just "Sessions". */
export function entryGroup({ group, tab }: SettingsEntry): string {
	const title = SETTINGS_TAB_TITLES[tab];
	return title === group ? title : `${title} · ${group}`;
}

/** [start, end) of the text to highlight. */
export type Range = readonly [number, number];

export interface SettingsMatch {
	description: Range[];
	entry: SettingsEntry;
	label: Range[];
}

export interface SettingsResultGroup {
	matches: SettingsMatch[];
	title: string;
}

/** Where any of the words are in a text, merged and in order. */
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

const SPACES = /\s+/;

/** The words of a query, lower case. */
export const queryWords = (query: string): string[] =>
	query.toLowerCase().split(SPACES).filter(Boolean);

/**
 * The entries every word of the query is found in, by name, description,
 * card or tab, grouped by where they are, in page order. Within a group the
 * ones whose name matches come first.
 */
export function searchSettings(
	query: string,
	list: readonly SettingsEntry[] = settingsEntries()
): SettingsResultGroup[] {
	const words = queryWords(query);
	if (words.length === 0) {
		return [];
	}
	const groups = new Map<string, SettingsMatch[]>();
	for (const entry of list) {
		const title = entryGroup(entry);
		const text =
			`${entry.label}\n${entry.description ?? ""}\n${title}`.toLowerCase();
		if (!words.every((word) => text.includes(word))) {
			continue;
		}
		const matches = groups.get(title) ?? [];
		matches.push({
			description: rangesOf(entry.description ?? "", words),
			entry,
			label: rangesOf(entry.label, words),
		});
		groups.set(title, matches);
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

/** How many settings the site-wide command menu lists at most. */
export const MENU_SETTINGS_MAX = 8;

/**
 * The settings the site-wide command menu (⌘K) lists for a query: the same
 * matches as the settings search, in its order, as one list. Names that
 * match come first, so a setting typed by name is never cut off by ones that
 * only mention the words.
 */
export function menuSettings(
	query: string,
	max = MENU_SETTINGS_MAX,
	list: readonly SettingsEntry[] = settingsEntries()
): SettingsMatch[] {
	const matches = searchSettings(query, list).flatMap((group) => group.matches);
	const named = matches.filter(({ label }) => label.length > 0);
	const rest = matches.filter(({ label }) => label.length === 0);
	return [...named, ...rest].slice(0, max);
}
