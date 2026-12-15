// When a friend's birthday gift window is open (pure, unit tested). The
// window opens at the start of the birthday in the receiver's own time zone
// (the rule of ../core/birthday.ts: their Settings time zone, else UTC; a
// 29 February birthday counts on 28 February in other years) and stays open
// for BIRTHDAY_GIFT_WINDOW_DAYS more calendar days. The gift's "birthday
// year" (one gift per sender, receiver and year) is the calendar year in
// which that birthday started.
import { BIRTHDAY_GIFT_WINDOW_DAYS } from "@hype/contracts/birthday-gifts";

import {
	isBirthdayOn,
	type LocalDate,
	localDate,
	type StoredBirthday,
} from "../core/birthday";

export interface BirthdayHolder {
	birthday?: StoredBirthday | null;
	settings?: { timezone?: string | null } | null;
}

export interface GiftWindow {
	/** Year in which the birthday this window belongs to started. */
	birthdayYear: number;
	/** Days left to send after today (0: today is the last day). */
	daysLeft: number;
	/** Today is the birthday itself. */
	today: boolean;
}

/** The calendar date `back` days before `date`. */
function daysBefore(date: LocalDate, back: number): LocalDate {
	const d = new Date(Date.UTC(date.year, date.month - 1, date.day - back));
	return {
		day: d.getUTCDate(),
		month: d.getUTCMonth() + 1,
		year: d.getUTCFullYear(),
	};
}

/** The open gift window of `holder`'s birthday at `now`, or null. */
export function giftWindow(
	holder: BirthdayHolder | null | undefined,
	now: Date
): GiftWindow | null {
	const birthday = holder?.birthday;
	if (!(birthday?.day && birthday.month)) {
		return null;
	}
	const today = localDate(now, holder?.settings?.timezone);
	for (let back = 0; back <= BIRTHDAY_GIFT_WINDOW_DAYS; back += 1) {
		const date = daysBefore(today, back);
		if (isBirthdayOn(birthday, date)) {
			return {
				birthdayYear: date.year,
				daysLeft: BIRTHDAY_GIFT_WINDOW_DAYS - back,
				today: back === 0,
			};
		}
	}
	return null;
}
