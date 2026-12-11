/**
 * Birthdays, as announced for TITAN 2.0: a free birthday package every year,
 * gifts from faction mates, and a special message when you join a server.
 *
 * A birthday is a month and a day only. Hype never stores a birth year or an
 * age. 29 February falls on 28 February in years without one.
 *
 * The server decides whether it is someone's birthday today (in their own
 * timezone) and sends `birthdayToday`; the helpers here are for showing dates
 * and counting down, and for the settings field.
 */

export interface Birthday {
	/** 1 to 31, valid for the month. */
	day: number;
	/** 1 (January) to 12 (December). */
	month: number;
}

/** The birthday fields the settings API adds to `general`. */
export interface BirthdaySettings {
	birthday?: Birthday | null;
	/** When the birthday can next be changed (once a year), or null. */
	birthdayLockedUntil?: string | null;
	/** Shown on the profile, in chat and to faction mates. */
	birthdayPublic?: boolean;
}

/** The yearly package, on the owner's own profile only. */
export interface BirthdayPackage {
	itemId: string;
	status: "waiting" | "opened";
}

export interface BirthdayGiftSender {
	avatar: string;
	name: string;
	steamId: string;
}

/** The birthday fields the profile API adds. */
export interface ProfileBirthday {
	/** Null when not set, or hidden from this viewer. */
	birthday?: Birthday | null;
	/** Gifts received today, owner only. */
	birthdayGifts?: { count: number; from: BirthdayGiftSender[] } | null;
	birthdayPackage?: BirthdayPackage | null;
	birthdayToday?: boolean;
}

export const MONTH_NAMES = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
] as const;

/** Days a month can have, counting 29 February. */
export function daysInMonth(month: number): number {
	if (month === 2) {
		return 29;
	}
	return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** A month and day that exist. */
export function isValidBirthday(b: Birthday | null | undefined): b is Birthday {
	return (
		!!b &&
		Number.isInteger(b.month) &&
		Number.isInteger(b.day) &&
		b.month >= 1 &&
		b.month <= 12 &&
		b.day >= 1 &&
		b.day <= daysInMonth(b.month)
	);
}

/** "14 March". */
export function formatBirthday(b: Birthday): string {
	return `${b.day} ${MONTH_NAMES[b.month - 1] ?? ""}`;
}

const isLeap = (year: number) =>
	(year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** The birthday in a given year, at 00:00 UTC (29 Feb is 28 Feb off leap years). */
export function birthdayIn(b: Birthday, year: number): Date {
	const day = b.month === 2 && b.day === 29 && !isLeap(year) ? 28 : b.day;
	return new Date(Date.UTC(year, b.month - 1, day));
}

/** Today's date at 00:00 UTC. */
const startOfDay = (now: Date) =>
	new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

/** Whole days until the next birthday: 0 on the day itself. */
export function daysUntilBirthday(b: Birthday, now: Date = new Date()): number {
	const today = startOfDay(now);
	let next = birthdayIn(b, today.getUTCFullYear());
	if (next.getTime() < today.getTime()) {
		next = birthdayIn(b, today.getUTCFullYear() + 1);
	}
	return Math.round((next.getTime() - today.getTime()) / 86_400_000);
}

/** "Today", "Tomorrow", "In 5 days". */
export function untilText(days: number): string {
	if (days === 0) {
		return "Today";
	}
	return days === 1 ? "Tomorrow" : `In ${days} days`;
}

/** Players whose birthday falls in the next `within` days, soonest first. */
export function upcomingBirthdays<T extends { birthday: Birthday | null }>(
	people: T[],
	within = 7,
	now: Date = new Date()
): (T & { birthday: Birthday; days: number })[] {
	return people
		.flatMap((p) =>
			isValidBirthday(p.birthday)
				? [
						{
							...p,
							birthday: p.birthday,
							days: daysUntilBirthday(p.birthday, now),
						},
					]
				: []
		)
		.filter((p) => p.days <= within)
		.sort((a, b) => a.days - b.days);
}

/** The gift shop, set up to send a birthday gift to one player. */
export const birthdayGiftHref = (steamId: string) =>
	`/gifts?to=${encodeURIComponent(steamId)}&occasion=birthday`;
