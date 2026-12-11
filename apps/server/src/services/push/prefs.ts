// Push preferences (Profile.notificationPrefs): per-category switches, master
// switch and quiet hours. Pure helpers — unit-tested without a database.
import type {
	NotificationPreferences,
	PushCategory,
	UpdateNotificationPreferencesRequest,
} from "@hype/contracts/push";
import { PUSH_CATEGORIES } from "@hype/contracts/push";

const DEFAULT_QUIET_START = 22 * 60;
const DEFAULT_QUIET_END = 8 * 60;

/** Shape stored on the Profile (every field optional: old profiles lack it). */
export interface StoredNotificationPrefs {
	categories?: Partial<Record<PushCategory, boolean | null>> | null;
	push?: boolean | null;
	quietHours?: {
		enabled?: boolean | null;
		end?: number | null;
		start?: number | null;
		timezone?: string | null;
	} | null;
}

export interface ProfilePrefsSource {
	notificationPrefs?: StoredNotificationPrefs | null;
	settings?: { timezone?: string | null } | null;
}

const isPushCategory = (value: string): value is PushCategory =>
	(PUSH_CATEGORIES as readonly string[]).includes(value);

/** Effective preferences with defaults filled in (everything on, quiet hours off). */
export function resolvePrefs(
	stored: StoredNotificationPrefs | null | undefined
): NotificationPreferences {
	const categories = Object.fromEntries(
		PUSH_CATEGORIES.map((c) => [c, stored?.categories?.[c] ?? true])
	) as Record<PushCategory, boolean>;
	const q = stored?.quietHours;
	return {
		categories,
		push: stored?.push ?? true,
		quietHours: {
			enabled: q?.enabled ?? false,
			end: q?.end ?? DEFAULT_QUIET_END,
			start: q?.start ?? DEFAULT_QUIET_START,
			timezone: q?.timezone ?? "",
		},
	};
}

/** `$set` paths for a PATCH (partial nested update, unknown categories ignored). */
export function prefsUpdate(
	body: UpdateNotificationPreferencesRequest
): Record<string, unknown> {
	const $set: Record<string, unknown> = {};
	if (body.push !== undefined) {
		$set["notificationPrefs.push"] = body.push;
	}
	for (const [category, value] of Object.entries(body.categories ?? {})) {
		if (isPushCategory(category) && typeof value === "boolean") {
			$set[`notificationPrefs.categories.${category}`] = value;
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

/** True inside the quiet window [start, end) — wraps past midnight when end < start. */
export function isQuietTime(
	prefs: NotificationPreferences,
	now: Date,
	profileTimezone?: string | null
): boolean {
	const { enabled, start, end, timezone } = prefs.quietHours;
	if (!enabled || start === end) {
		return false;
	}
	const minute = localMinuteOfDay(now, timezone || profileTimezone || "UTC");
	return start < end
		? minute >= start && minute < end
		: minute >= start || minute < end;
}

export type PushDecision =
	| { allowed: true }
	| { allowed: false; reason: "disabled" | "category" | "quiet_hours" };

/** Whether a notification of `category` may be pushed to this profile now. */
export function pushDecision(
	source: ProfilePrefsSource | null | undefined,
	category: string,
	now: Date
): PushDecision {
	const prefs = resolvePrefs(source?.notificationPrefs);
	if (!prefs.push) {
		return { allowed: false, reason: "disabled" };
	}
	if (isPushCategory(category) && !prefs.categories[category]) {
		return { allowed: false, reason: "category" };
	}
	if (isQuietTime(prefs, now, source?.settings?.timezone)) {
		return { allowed: false, reason: "quiet_hours" };
	}
	return { allowed: true };
}
