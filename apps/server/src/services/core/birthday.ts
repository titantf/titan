// Player birthdays. A player opts in by saving a day and month in Settings
// (never a year, so no age is stored or shown). On that day their name gets a
// birthday badge on the site and in game chat, and they are listed in the
// home page "Birthdays today" card.
//
// Time zone rule: the birthday is the player's own calendar day, read in the
// time zone they chose in Settings > General, or UTC when they chose none. A
// birthday should start at the player's own midnight, not at a fixed server
// hour that falls mid-afternoon for half the players. A 29 February birthday
// is celebrated on 28 February in other years.
//
// Change rule: edits are free for 24 hours after a new value is first saved
// (to fix a slip), then the value is locked for a year. Removing is always
// allowed but keeps the lock, so the badge cannot be moved around the
// calendar to show more than once a year.
import { ProfileModel } from "@hype/db";
import { z } from "zod";

const DAY_MS = 86_400_000;
export const BIRTHDAY_EDIT_GRACE_MS = DAY_MS;
export const BIRTHDAY_LOCK_MS = 365 * DAY_MS;

/** Most days per month (February allows the 29th). */
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

export const birthdayInputSchema = z
	.object({
		day: z.number().int().min(1).max(31),
		month: z.number().int().min(1).max(12),
	})
	.refine((b) => b.day <= (MONTH_DAYS[b.month - 1] ?? 0), {
		message: "That day does not exist in that month",
		path: ["day"],
	});
export type BirthdayInput = z.infer<typeof birthdayInputSchema>;

export interface StoredBirthday {
	day?: number | null;
	lockedUntil?: Date | null;
	month?: number | null;
	setAt?: Date | null;
}

interface BirthdayOwner {
	birthday?: StoredBirthday | null;
	settings?: { timezone?: string | null } | null;
}

/** Fields a player reference needs to tell whether it is their birthday. */
export const BIRTHDAY_PROFILE_FIELDS = "birthday settings.timezone";
export const BIRTHDAY_PROJECTION = {
	birthday: 1,
	"settings.timezone": 1,
} as const;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timezone: string): Intl.DateTimeFormat {
	const key = timezone || "UTC";
	let f = formatters.get(key);
	if (!f) {
		try {
			f = new Intl.DateTimeFormat("en-US", {
				day: "numeric",
				month: "numeric",
				timeZone: key,
				year: "numeric",
			});
		} catch {
			// A stored zone the runtime no longer knows: fall back to UTC.
			f = formatterFor("UTC");
		}
		formatters.set(key, f);
	}
	return f;
}

export interface LocalDate {
	day: number;
	month: number;
	year: number;
}

/** Calendar date at `now` in `timezone` (empty or unknown: UTC). */
export function localDate(now: Date, timezone?: string | null): LocalDate {
	const parts = formatterFor(timezone ?? "").formatToParts(now);
	const num = (type: string) =>
		Number(parts.find((p) => p.type === type)?.value ?? 0);
	return { day: num("day"), month: num("month"), year: num("year") };
}

const isLeapYear = (y: number) =>
	(y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Is a birthday on this calendar date (29 Feb counts on 28 Feb in other years)? */
export function isBirthdayOn(
	birthday: StoredBirthday | null | undefined,
	date: LocalDate
): boolean {
	if (!(birthday?.month && birthday.day)) {
		return false;
	}
	if (birthday.month === date.month && birthday.day === date.day) {
		return true;
	}
	return (
		birthday.month === 2 &&
		birthday.day === 29 &&
		date.month === 2 &&
		date.day === 28 &&
		!isLeapYear(date.year)
	);
}

/** True while it is this player's birthday in their own time zone. */
export function isBirthdayToday(
	owner: BirthdayOwner | null | undefined,
	now: Date = new Date()
): boolean {
	if (!owner?.birthday?.month) {
		return false;
	}
	return isBirthdayOn(owner.birthday, localDate(now, owner.settings?.timezone));
}

/**
 * Every (month, day) that is someone's birthday somewhere right now: local
 * dates run from UTC−12 to UTC+14, so yesterday, today and tomorrow in UTC,
 * plus 29 Feb when one of those is 28 Feb of a common year.
 */
export function birthdayCandidates(
	now: Date
): { day: number; month: number }[] {
	const out: { day: number; month: number }[] = [];
	for (const offset of [-1, 0, 1]) {
		const d = localDate(new Date(now.getTime() + offset * DAY_MS), "UTC");
		out.push({ day: d.day, month: d.month });
		if (d.month === 2 && d.day === 28 && !isLeapYear(d.year)) {
			out.push({ day: 29, month: 2 });
		}
	}
	return out;
}

/** Mongo filter for profiles with a birthday on one of `days` (index on day and month). */
export const birthdayDaysFilter = (
	days: readonly { day: number; month: number }[]
) => ({
	$or: days.map((c) => ({ "birthday.day": c.day, "birthday.month": c.month })),
});

/** Cap on rows read for the home list (the index makes this a small range scan). */
const CANDIDATE_SCAN_LIMIT = 500;

/**
 * Public profiles whose birthday it is right now in their own time zone,
 * highest XP first. `fields` is the caller's player projection.
 */
export async function findBirthdaysToday<T>(
	fields: Record<string, 1>,
	now: Date = new Date()
): Promise<T[]> {
	const rows = await ProfileModel.find({
		...birthdayDaysFilter(birthdayCandidates(now)),
		"settings.privateProfile": { $ne: true },
	})
		.select({ ...fields, ...BIRTHDAY_PROJECTION })
		.sort({ score: -1, _id: 1 })
		.limit(CANDIDATE_SCAN_LIMIT)
		.lean<(T & BirthdayOwner)[]>();
	return rows.filter((r) => isBirthdayToday(r, now));
}

export type BirthdayChange =
	| { ok: true; update: Record<string, unknown> }
	| { lockedUntil: Date; ok: false };

/**
 * Mongo update for saving (`next`) or removing (`null`) a birthday, or the
 * date the player may change it again. Pure, so the rules are unit tested.
 */
export function birthdayChange(
	current: StoredBirthday | null | undefined,
	next: BirthdayInput | null,
	now: Date = new Date()
): BirthdayChange {
	if (next === null) {
		if (!(current?.month || current?.day)) {
			return { ok: true, update: {} };
		}
		// Nulled, not $unset: the game rev watcher reads `updatedFields` only,
		// so the in-game tag drops at once (services/game/core/foundation.ts).
		return {
			ok: true,
			update: { $set: { "birthday.day": null, "birthday.month": null } },
		};
	}
	if (current?.month === next.month && current.day === next.day) {
		return { ok: true, update: {} };
	}
	const inGrace =
		Boolean(current?.setAt) &&
		now.getTime() < (current?.setAt?.getTime() ?? 0) + BIRTHDAY_EDIT_GRACE_MS;
	if (inGrace) {
		return {
			ok: true,
			update: {
				$set: { "birthday.day": next.day, "birthday.month": next.month },
			},
		};
	}
	if (current?.lockedUntil && now < current.lockedUntil) {
		return { lockedUntil: current.lockedUntil, ok: false };
	}
	return {
		ok: true,
		update: {
			$set: {
				birthday: {
					day: next.day,
					lockedUntil: new Date(now.getTime() + BIRTHDAY_LOCK_MS),
					month: next.month,
					setAt: now,
				},
			},
		},
	};
}

/** Settings view: the saved value and when it can next change (null = now). */
export function birthdaySettings(
	stored: StoredBirthday | null | undefined,
	now: Date = new Date()
): {
	day: number | null;
	editableUntil: string | null;
	lockedUntil: string | null;
	month: number | null;
} {
	const graceEnd = stored?.setAt
		? new Date(stored.setAt.getTime() + BIRTHDAY_EDIT_GRACE_MS)
		: null;
	const inGrace = graceEnd !== null && now < graceEnd;
	const locked =
		!inGrace && stored?.lockedUntil && now < stored.lockedUntil
			? stored.lockedUntil
			: null;
	return {
		day: stored?.day ?? null,
		editableUntil: inGrace && graceEnd ? graceEnd.toISOString() : null,
		lockedUntil: locked ? locked.toISOString() : null,
		month: stored?.month ?? null,
	};
}
