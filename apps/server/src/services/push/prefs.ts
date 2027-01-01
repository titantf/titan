// Push preferences (Profile.notificationPrefs): one switch per place, one per
// category (shared by all places) and quiet hours. Pure helpers — unit-tested without a database.
import {
	type NotificationPreferences,
	PUSH_CATEGORIES,
	type PushCategory,
	type UpdateNotificationPreferencesRequest,
} from "@hype/contracts/push";

const DEFAULT_QUIET_START = 22 * 60;
const DEFAULT_QUIET_END = 8 * 60;

/** Shape stored on the Profile (every field optional: old profiles lack it). */
export interface StoredNotificationPrefs {
	/** The Activity switch once the player set it (see the db schema). */
	activity?: boolean | null;
	categories?: Partial<Record<PushCategory, boolean | null>> | null;
	eventReminders?: boolean | null;
	guildGiveaways?: boolean | null;
	launcher?: boolean | null;
	launcherQuietInGame?: boolean | null;
	newVotes?: boolean | null;
	push?: boolean | null;
	quietHours?: {
		enabled?: boolean | null;
		end?: number | null;
		start?: number | null;
		timezone?: string | null;
	} | null;
	showPrivateText?: boolean | null;
	stormReminders?: boolean | null;
	voteResults?: boolean | null;
	wishlistBack?: boolean | null;
	wishlistSale?: boolean | null;
}

export interface ProfilePrefsSource {
	notificationPrefs?: StoredNotificationPrefs | null;
	settings?: { timezone?: string | null } | null;
}

const isPushCategory = (value: string): value is PushCategory =>
	(PUSH_CATEGORIES as readonly string[]).includes(value);

/** Likes and awards: they obey the Activity switch, whichever category their row has. */
const LIKE_TYPES: ReadonlySet<string> = new Set([
	"forum.award",
	"forum.comment.like",
	"forum.reaction",
	"social.award",
	"social.comment_like",
	"social.like",
	"social.reaction",
	"social.repost",
]);
/**
 * From one player to another, who waits for an answer: with the Team switch,
 * next to guild and faction invites. Messages and friend requests are stored
 * as activity, which is off by default (#4367).
 */
const PEOPLE_TYPES: ReadonlySet<string> = new Set([
	"lfg.invite",
	"party.accept",
	"party.invite",
	"party.request",
	"servers.challenge",
	"social.friend_accept",
	"social.friend_request",
	"social.group_invite",
	"social.group_mention",
	"social.group_message",
	"social.message",
]);
/**
 * Rewards and the results of the player's own tournaments (#4368): stored as
 * activity, but they belong to the Items switch.
 */
const REWARD_TYPES: ReadonlySet<string> = new Set([
	"achievement.tier",
	"boost.start",
	"boost.welcome",
	"event.tug_reward",
	"flair.season-reward",
	"medal.earned",
	"season.reward",
	"social.temperature_of_love",
	"title.awarded",
	"title.granted",
	"tournament.advanced",
	"tournament.cancelled",
	"tournament.out",
	"tournament.reward",
	"tournament.won",
]);
/**
 * Asked for one by one (the event, Storm, wishlist and guild giveaway switches,
 * a server's own bell, the Interested button), so no category switch applies.
 * ./alerts.ts, storms/notices, servers/interested, wishlist/notices and
 * casino/giveaway-guild create them only when wanted.
 */
const OWN_SWITCH_TYPES: ReadonlySet<string> = new Set([
	"event.starting_soon",
	"event.storm_soon",
	"guild.giveaway",
	"server.seeding",
	"servers.interested",
	"wishlist.back",
	"wishlist.sale",
]);

interface NotificationKind {
	category?: string | null;
	type: string;
}

/**
 * Rows stored as `system` or `support` say who wrote them, not what they are
 * about. These types have a switch of their own: what the shop brought, and
 * rewards.
 */
const GENERAL_SWITCHES: readonly (readonly [string, PushCategory])[] = [
	["exchange.", "store"],
	["gempack.", "store"],
	["giftcard.", "store"],
	["plus.", "store"],
	["casino.giveaway.won", "items"],
	["legends.", "items"],
	["referral.", "items"],
];

/** What the Support switch names: answers to tickets and ban appeals. */
const SUPPORT_TYPES = ["ban-appeal.", "support."] as const;

/** The switch of a row stored as `system` or `support`. */
function generalSwitchOf({ category, type }: NotificationKind): PushCategory {
	const own = GENERAL_SWITCHES.find(([start]) => type.startsWith(start));
	if (own) {
		return own[1];
	}
	return category === "support" &&
		SUPPORT_TYPES.some((start) => type.startsWith(start))
		? "support"
		: "system";
}

/** The category whose switch a notification obeys (also its group on a device). */
export function switchCategoryOf(row: NotificationKind): PushCategory {
	if (LIKE_TYPES.has(row.type)) {
		return "activity";
	}
	if (PEOPLE_TYPES.has(row.type)) {
		return "team";
	}
	if (REWARD_TYPES.has(row.type)) {
		return "items";
	}
	const { category } = row;
	return category &&
		isPushCategory(category) &&
		category !== "support" &&
		category !== "system"
		? category
		: generalSwitchOf(row);
}

/**
 * Effective preferences with defaults filled in: everything on except Activity
 * (likes, follows, comments) and Storm reminders, quiet hours off, no quoted
 * text.
 */
export function resolvePrefs(
	stored: StoredNotificationPrefs | null | undefined
): NotificationPreferences {
	const categories = Object.fromEntries(
		PUSH_CATEGORIES.map((c) => [c, stored?.categories?.[c] ?? true])
	) as Record<PushCategory, boolean>;
	categories.activity = stored?.activity ?? false;
	const q = stored?.quietHours;
	return {
		categories,
		eventReminders: stored?.eventReminders ?? true,
		guildGiveaways: stored?.guildGiveaways ?? true,
		launcher: stored?.launcher ?? true,
		launcherQuietInGame: stored?.launcherQuietInGame ?? true,
		newVotes: stored?.newVotes ?? true,
		push: stored?.push ?? true,
		quietHours: {
			enabled: q?.enabled ?? false,
			end: q?.end ?? DEFAULT_QUIET_END,
			start: q?.start ?? DEFAULT_QUIET_START,
			timezone: q?.timezone ?? "",
		},
		showPrivateText: stored?.showPrivateText ?? false,
		stormReminders: stored?.stormReminders ?? false,
		voteResults: stored?.voteResults ?? true,
		wishlistBack: stored?.wishlistBack ?? true,
		wishlistSale: stored?.wishlistSale ?? true,
	};
}

/** Switches that are one stored field each. */
const FLAGS = [
	"eventReminders",
	"guildGiveaways",
	"launcher",
	"launcherQuietInGame",
	"newVotes",
	"push",
	"showPrivateText",
	"stormReminders",
	"voteResults",
	"wishlistBack",
	"wishlistSale",
] as const;

/** `$set` paths for a PATCH (partial nested update, unknown categories ignored). */
export function prefsUpdate(
	body: UpdateNotificationPreferencesRequest
): Record<string, unknown> {
	const $set: Record<string, unknown> = {};
	for (const flag of FLAGS) {
		if (body[flag] !== undefined) {
			$set[`notificationPrefs.${flag}`] = body[flag];
		}
	}
	for (const [category, value] of Object.entries(body.categories ?? {})) {
		if (isPushCategory(category) && typeof value === "boolean") {
			$set[
				category === "activity"
					? "notificationPrefs.activity"
					: `notificationPrefs.categories.${category}`
			] = value;
		}
	}
	for (const [key, value] of Object.entries(body.quietHours ?? {})) {
		if (value !== undefined) {
			$set[`notificationPrefs.quietHours.${key}`] = value;
		}
	}
	return $set;
}

/** Minutes after local midnight of `now` in `timeZone` (UTC when invalid). */
export function localMinuteOfDay(now: Date, timeZone: string): number {
	let parts: Intl.DateTimeFormatPart[];
	try {
		parts = new Intl.DateTimeFormat("en-US", {
			hour: "2-digit",
			hourCycle: "h23",
			minute: "2-digit",
			timeZone: timeZone || "UTC",
		}).formatToParts(now);
	} catch {
		return now.getUTCHours() * 60 + now.getUTCMinutes();
	}
	const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
	const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
	return (hour % 24) * 60 + minute;
}

/**
 * The zone quiet hours count in: the one in Settings > General. The zone the
 * phone app stored counts only for an account without one.
 */
export const quietZoneOf = (
	prefs: NotificationPreferences,
	profileTimezone?: string | null
): string => profileTimezone || prefs.quietHours.timezone;

/** True inside the quiet window [start, end) — wraps past midnight when end < start. */
export function isQuietTime(
	prefs: NotificationPreferences,
	now: Date,
	profileTimezone?: string | null
): boolean {
	const { enabled, start, end } = prefs.quietHours;
	if (!enabled || start === end) {
		return false;
	}
	const minute = localMinuteOfDay(now, quietZoneOf(prefs, profileTimezone));
	return start < end
		? minute >= start && minute < end
		: minute >= start || minute < end;
}

export type DeliveryDecision =
	{ allowed: true } | { allowed: false; reason: "category" | "quiet_hours" };

/** Whether `row` may be shown now in any place (category switch, quiet hours). */
export function deliveryDecision(
	source: ProfilePrefsSource | null | undefined,
	row: NotificationKind,
	now: Date
): DeliveryDecision {
	const prefs = resolvePrefs(source?.notificationPrefs);
	if (
		!(OWN_SWITCH_TYPES.has(row.type) || prefs.categories[switchCategoryOf(row)])
	) {
		return { allowed: false, reason: "category" };
	}
	if (isQuietTime(prefs, now, source?.settings?.timezone)) {
		return { allowed: false, reason: "quiet_hours" };
	}
	return { allowed: true };
}
