// The player settings of `@hype/contracts/player-settings` on the account:
// where each key is stored, how an old stored value is read, who may change
// it, and the one write path (issue #668). Nothing was moved for this: every
// key keeps the Profile field it always had, so old choices read through here.
//
// Every write also stamps the key, because the game API is last-write-wins per
// key (docs/game/ARCHITECTURE.md §9.3): `gameSettingsUpdatedAt` and
// `plusUpdatedAt` are the game's maps, `settingsUpdatedAt` holds the rest.
import { DomainError } from "@hype/contracts/errors";
import { FEED_SETTING_KEYS } from "@hype/contracts/feed-settings";
import {
	PLAYER_SETTING_DEFAULTS,
	PLAYER_SETTINGS,
	type PlayerSetting,
	type PlayerSettingKey,
	type PlayerSettingsPatch,
	type PlayerSettingsResponse,
	type PlayerSettingValues,
} from "@hype/contracts/player-settings";
import { SITE_CHOICE_KEYS } from "@hype/contracts/site-choice-settings";
import { type mongoose, ProfileModel } from "@hype/db";

import { checkRolesOfUserNow } from "../discord-bot/role-nudge";
import { assertOwnPreset } from "../inventory/presets/list";
import { switchedOff, withdrawMoments } from "../social/moment-posts";
import { assertJoinMessage } from "./join-message";
import {
	lockedOptionsOf,
	mayUse,
	type SettingsViewer,
	shownValue,
} from "./player-setting-options";

/** The fields of a lean Profile this module reads. */
export type SettingsProfile = object;

type StampMap = "gameSettingsUpdatedAt" | "plusUpdatedAt" | "settingsUpdatedAt";

interface Place {
	path: string;
	/** `<map>.<key>` paths of the write time, all written together. */
	stamps: readonly string[];
}

const LIST: readonly (PlayerSetting & { key: PlayerSettingKey })[] =
	PLAYER_SETTINGS;

/** `settings.dark`: the number is the place in this list. */
const APPEARANCES = ["system", "dark", "light", "lightsout", "classic", "navy"];

const at = (path: string, ...stamps: `${StampMap}.${string}`[]): Place => ({
	path,
	stamps,
});

/** Every key that is not simply `gameSettings.<key>`. */
const PLACES: Partial<Record<PlayerSettingKey, Place>> = {
	accent: at("settings.theme", "settingsUpdatedAt.accent"),
	appearance: at("settings.dark", "settingsUpdatedAt.appearance"),
	autoUpdateContent: at(
		"launcherSettings.autoUpdateContent",
		"settingsUpdatedAt.autoUpdateContent"
	),
	chatPrefixColor: at("chatPrefixColor", "plusUpdatedAt.chatPrefixColor"),
	chatRainbowMessage: at(
		"chatRainbowMessage",
		"plusUpdatedAt.chatRainbowMessage"
	),
	chatRainbowName: at("chatRainbowName", "plusUpdatedAt.chatRainbowName"),
	chatRainbowTag: at("chatRainbowTag", "plusUpdatedAt.chatRainbowTag"),
	customTitle: at("customTitle", "plusUpdatedAt.customTitle"),
	customTitleBlu: at("customTitleBlu", "plusUpdatedAt.customTitleBlu"),
	customTitleBluColor: at(
		"customTitleBluColor",
		"plusUpdatedAt.customTitleBluColor"
	),
	customTitleColor: at("customTitleColor", "plusUpdatedAt.customTitleColor"),
	customTitleRed: at("customTitleRed", "plusUpdatedAt.customTitleRed"),
	customTitleRedColor: at(
		"customTitleRedColor",
		"plusUpdatedAt.customTitleRedColor"
	),
	friendsList: at("settings.friendsList", "settingsUpdatedAt.friendsList"),
	fullWidth: at("settings.fullWidth", "settingsUpdatedAt.fullWidth"),
	hideAdminLevel: at(
		"settings.hideAdminLevel",
		"settingsUpdatedAt.hideAdminLevel"
	),
	hideContributorLevel: at(
		"settings.hideContributorLevel",
		"settingsUpdatedAt.hideContributorLevel"
	),
	hideRoleIcons: at(
		"settings.hideRoleIcons",
		"settingsUpdatedAt.hideRoleIcons"
	),
	joinMessage: at("joinMessage", "plusUpdatedAt.joinMessage"),
	launchOptions: at(
		"launcherSettings.launchOptions",
		"settingsUpdatedAt.launchOptions"
	),
	nameColor: at("nameColor", "plusUpdatedAt.nameColor"),
	navbar: at("settings.navbar", "settingsUpdatedAt.navbar"),
	navbarIntensity: at(
		"settings.intensity",
		"settingsUpdatedAt.navbarIntensity"
	),
	navbarInverse: at(
		"settings.inverseNavbar",
		"settingsUpdatedAt.navbarInverse"
	),
	privateContracts: at(
		"settings.privateContracts",
		"settingsUpdatedAt.privateContracts"
	),
	privateInventory: at(
		"settings.privateInventory",
		"settingsUpdatedAt.privateInventory"
	),
	privateMessages: at(
		"settings.privateMessages",
		"settingsUpdatedAt.privateMessages"
	),
	privateMessagesInGame: at(
		"settings.privateMessagesInGame",
		"settingsUpdatedAt.privateMessagesInGame"
	),
	privateProfile: at(
		"settings.privateProfile",
		"settingsUpdatedAt.privateProfile"
	),
	readTicks: at("settings.readTicks", "settingsUpdatedAt.readTicks"),
	// The game writes the colour as a Titan+ field and reads it as a setting too.
	targetHudColor: at(
		"gameSettings.targetHudColor",
		"gameSettingsUpdatedAt.targetHudColor",
		"plusUpdatedAt.targetHudColor"
	),
	targetHudStatus: at("targetHudStatus", "plusUpdatedAt.targetHudStatus"),
	tradeOffersSteam: at(
		"settings.tradeOffersSteam",
		"settingsUpdatedAt.tradeOffersSteam"
	),
	tradeOffersTitan: at(
		"settings.tradeOffersTitan",
		"settingsUpdatedAt.tradeOffersTitan"
	),
	trailColor: at("trailColor", "plusUpdatedAt.trailColor"),
	trailType: at("trailType", "plusUpdatedAt.trailType"),
	undercover: at("settings.undercover", "settingsUpdatedAt.undercover"),
	walletLeather: at(
		"settings.walletLeather",
		"settingsUpdatedAt.walletLeather"
	),
	wishlist: at("settings.wishlist", "settingsUpdatedAt.wishlist"),
	...Object.fromEntries(
		[...FEED_SETTING_KEYS, ...SITE_CHOICE_KEYS].map((key) => [
			key,
			at(`settings.${key}`, `settingsUpdatedAt.${key}`),
		])
	),
};

const placeOf = (key: PlayerSettingKey): Place =>
	PLACES[key] ?? at(`gameSettings.${key}`, `gameSettingsUpdatedAt.${key}`);

/** The value at a dot path of a lean document (its Maps are plain objects). */
function valueAt(doc: unknown, path: string): unknown {
	let value: unknown = doc;
	for (const part of path.split(".")) {
		if (value instanceof Map) {
			value = value.get(part);
		} else if (value && typeof value === "object") {
			value = (value as Record<string, unknown>)[part];
		} else {
			return;
		}
	}
	return value;
}

/** The newest of the stamps, as epoch milliseconds; 0 without any. */
function stampAt(doc: unknown, stamps: readonly string[]): number {
	const times = stamps.map((path) => {
		const value = valueAt(doc, path);
		return value instanceof Date ? value.getTime() : 0;
	});
	return Math.max(0, ...times);
}

/* ---------------------------------- read ----------------------------------- */

const CONTROL_RE = /[\p{Cc}\u2028\u2029]/gu;
const COLOUR_PREFIX_RE = /^(#|0x)/i;
const STORED_HEX_RE = /^[0-9a-f]{1,6}$/i;
/** RRGGBBAA of a colour with `alpha` (the target HUD's opacity). */
const STORED_ALPHA_RE = /^[0-9a-f]{8}$/i;
const WHOLE_NUMBER_RE = /^-?\d{1,2}$/;

/**
 * A stored value as the list allows it: the default when it was never set or
 * is not a value of this setting, numbers pulled inside the limits, text
 * without control characters, colours as six hex digits (eight with `alpha`).
 */
export function readStored(
	setting: PlayerSetting,
	raw: unknown
): boolean | number | string {
	switch (setting.type) {
		case "boolean":
			return typeof raw === "boolean" ? raw : setting.default;
		case "integer": {
			if (typeof raw !== "number" || !Number.isFinite(raw)) {
				return setting.default;
			}
			const { max, min, step } = setting;
			const steps = Math.round((raw - min) / step);
			return Math.min(max, Math.max(min, min + steps * step));
		}
		case "choice":
			return (
				setting.options.find((option) => option.value === raw)?.value ??
				setting.default
			);
		case "colour": {
			const hex =
				typeof raw === "string" ? raw.trim().replace(COLOUR_PREFIX_RE, "") : "";
			if (setting.alpha && STORED_ALPHA_RE.test(hex)) {
				return hex.toUpperCase();
			}
			// Old colours may miss leading zeros; the game reads them as a number.
			return STORED_HEX_RE.test(hex)
				? hex.toUpperCase().padStart(6, "0")
				: setting.default;
		}
		default:
			return typeof raw === "string"
				? raw.replace(CONTROL_RE, "").slice(0, setting.maxLength).trim()
				: setting.default;
	}
}

const PREFIX_STAMP = "gameSettingsUpdatedAt.chatPrefix";
const TIERS_STAMP = "gameSettingsUpdatedAt.levelTiers";
const CHAT_PREFIX = LIST.find(({ key }) => key === "chatPrefix");

/**
 * The chat prefix has two stored fields: the game writes `chatPrefix` (text),
 * the old website only `levelTiers` (a number). The newest write counts, and
 * the game's when neither is newer.
 */
export function chatPrefixOf(profile: SettingsProfile | null): number {
	const valid = (value: unknown) =>
		CHAT_PREFIX?.type === "choice" &&
		CHAT_PREFIX.options.some((option) => option.value === value)
			? Number(value)
			: null;
	const text = valueAt(profile, "gameSettings.chatPrefix");
	const game =
		typeof text === "string" && WHOLE_NUMBER_RE.test(text)
			? valid(Number(text))
			: null;
	const site = valid(valueAt(profile, "gameSettings.levelTiers"));
	if (game === null || site === null) {
		return game ?? site ?? PLAYER_SETTING_DEFAULTS.chatPrefix;
	}
	const siteIsNewer =
		stampAt(profile, [TIERS_STAMP]) > stampAt(profile, [PREFIX_STAMP]);
	return siteIsNewer ? site : game;
}

/**
 * True for a stored value that nobody chose: a setting whose default changed
 * (`needsStamp`) counts only with its write time. An older release's database
 * default filled in the value without one; every write path stamps it.
 */
export function isFilledIn(
	profile: SettingsProfile | null,
	key: string
): boolean {
	const setting = LIST.find((row) => row.key === key);
	return (
		setting?.type === "boolean" &&
		setting.needsStamp === true &&
		stampAt(profile, placeOf(setting.key).stamps) === 0
	);
}

function currentValue(
	profile: SettingsProfile,
	setting: PlayerSetting & { key: PlayerSettingKey }
) {
	if (setting.key === "chatPrefix") {
		return chatPrefixOf(profile);
	}
	if (isFilledIn(profile, setting.key)) {
		return setting.default;
	}
	const raw = valueAt(profile, placeOf(setting.key).path);
	return readStored(
		setting,
		setting.key === "appearance" ? APPEARANCES[Number(raw)] : raw
	);
}

/** Does this chat prefix show something only some players have? Then `held` counts. */
export const prefixNeeds = (value: number): boolean =>
	CHAT_PREFIX?.type === "choice" &&
	CHAT_PREFIX.options.some(
		(option) => option.value === value && option.needs !== undefined
	);

/**
 * May this player store this chat prefix? The option's access and needs in the
 * shared list, the rule of the website, the !settings menu and the chat line (#729).
 * A value that is not an option is not locked: reading falls back to the default.
 */
export const mayPickChatPrefix = (
	value: number,
	viewer: SettingsViewer
): boolean =>
	CHAT_PREFIX === undefined ||
	!lockedOptionsOf(CHAT_PREFIX, viewer).includes(value);

/** Everything `GET /api/core/player-settings` answers, from a lean Profile. */
export function playerSettingsView(
	profile: SettingsProfile,
	viewer: SettingsViewer
): PlayerSettingsResponse {
	const values: Partial<Record<PlayerSettingKey, boolean | number | string>> =
		{};
	const view: PlayerSettingsResponse = {
		lockedOptions: {},
		lockedSettings: [],
		saved: [],
		updatedAt: {},
		values: values as PlayerSettingValues,
	};
	for (const setting of LIST) {
		const { key } = setting;
		const value = shownValue(setting, currentValue(profile, setting), viewer);
		values[key] = value;
		const stamps = [...placeOf(key).stamps];
		if (key === "chatPrefix") {
			stamps.push(TIERS_STAMP);
		}
		const stamp = stampAt(profile, stamps);
		if (stamp > 0) {
			view.updatedAt[key] = new Date(stamp).toISOString();
		}
		// Choices from before stamps show by not being the default.
		if (stamp > 0 || value !== setting.default) {
			view.saved.push(key);
		}
		if (!mayUse(setting.access, viewer)) {
			view.lockedSettings.push(key);
		}
		const lockedOptions = lockedOptionsOf(setting, viewer);
		if (lockedOptions.length > 0) {
			view.lockedOptions[key] = lockedOptions;
		}
	}
	return view;
}

/* ---------------------------------- write ---------------------------------- */

/**
 * 403 SETTING_LOCKED when the patch holds a setting or option this player may
 * not use; 400 INVALID_TEXT for a join message chat may not show.
 */
export function assertMayChange(
	patch: PlayerSettingsPatch,
	viewer: SettingsViewer
): void {
	const locked = LIST.filter((setting) => {
		const value = patch[setting.key];
		return (
			value !== undefined &&
			!(
				mayUse(setting.access, viewer) &&
				!lockedOptionsOf(setting, viewer).includes(value as number | string)
			)
		);
	});
	if (locked.length > 0) {
		throw new DomainError(
			403,
			"SETTING_LOCKED",
			locked.some((setting) => setting.access === "plus")
				? "Titan+ is required"
				: `You cannot use this ${locked[0]?.label.toLowerCase()}`,
			{ keys: locked.map((setting) => setting.key) }
		);
	}
	if (patch.joinMessage !== undefined) {
		assertJoinMessage(patch.joinMessage);
	}
}

/** The `$set` of a patch: each key's stored field and its write time. */
function updateOf(
	patch: PlayerSettingsPatch,
	now: Date
): Record<string, unknown> {
	const $set: Record<string, unknown> = {};
	for (const { key } of LIST) {
		const value = patch[key];
		if (value === undefined) {
			continue;
		}
		const { path, stamps } = placeOf(key);
		$set[path] =
			key === "appearance" ? APPEARANCES.indexOf(String(value)) : value;
		for (const stamp of stamps) {
			$set[stamp] = now;
		}
	}
	if (patch.chatPrefix !== undefined) {
		$set["gameSettings.chatPrefix"] = String(patch.chatPrefix);
		$set["gameSettings.levelTiers"] = patch.chatPrefix;
		$set[TIERS_STAMP] = now;
	}
	// The player has said who may see the list, so the page stops asking (#4987).
	if (patch.wishlist !== undefined) {
		$set["settings.wishlistAsk"] = false;
	}
	// The old site's settings.php: custom item sounds on means installed.
	if (patch.mute !== undefined) {
		$set["gameSettings.installed"] = !patch.mute;
		$set["gameSettingsUpdatedAt.installed"] = now;
	}
	return $set;
}

/**
 * Writes checked values (`assertMayChange` first); the lean Profile after it,
 * null when it is gone. Feed posts the player turned off go too (#755), and so
 * do the Discord roles a private profile does not show.
 */
export async function savePlayerSettings(
	profileId: mongoose.Types.ObjectId,
	patch: PlayerSettingsPatch,
	now = new Date()
) {
	if (patch.loadoutPreset !== undefined) {
		// A preset can be deleted (#2024): then it cannot be the one in use.
		const owner = await ProfileModel.findById(profileId, { userId: 1 }).lean();
		if (owner) {
			await assertOwnPreset(owner.userId, Number(patch.loadoutPreset));
		}
	}
	const profile = await ProfileModel.findOneAndUpdate(
		{ _id: profileId },
		{ $set: updateOf(patch, now) },
		{ returnDocument: "after" }
	).lean();
	if (profile) {
		await withdrawMoments(profile.userId, switchedOff(patch), now);
		if (patch.privateProfile !== undefined) {
			await checkRolesOfUserNow(profile.userId);
		}
	}
	return profile;
}

/**
 * Write times for a route that sets stored fields itself (the older settings
 * sections), so `saved` and `updatedAt` also know those choices.
 */
export function stampsForPaths(
	paths: readonly string[],
	now = new Date()
): Record<string, Date> {
	const written = new Set(paths);
	return Object.fromEntries(
		LIST.map(({ key }) => placeOf(key))
			.filter(({ path }) => written.has(path))
			.flatMap(({ stamps }) => stamps.map((stamp) => [stamp, now]))
	);
}
