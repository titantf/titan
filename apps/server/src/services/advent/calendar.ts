// The advent calendar document: which one is current, and how the default
// one is made.
//
// A calendar is 25 doors on 25 consecutive UTC days. The real one runs 1 to 25
// December; the demo seed makes one around today so every door state can be
// seen (scripts/seed-demo/sections/advent.ts). `liveAt` is the moment it went
// live: doors dated before that UTC day are snowed in (./rules.ts).
import {
	ADVENT_DOORS,
	ADVENT_KEEPSAKE_DAYS,
	ADVENT_REWARD_CAPS,
} from "@hype/contracts/advent-rules";
import { CHRISTMAS_2026 } from "@hype/contracts/flair-catalog";
import { AdventCalendarModel, type mongoose } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { type ResolvedPlan, resolveDefaultPlan } from "./plan";
import { addDays, type CalendarLike, dayStart, utcDayKey } from "./rules";

export type CalendarDoc = CalendarLike & {
	_id: mongoose.Types.ObjectId;
	reminderSentAt?: Date | null;
};

/**
 * The season the default calendar belongs to: the one season source on main
 * (1 Dec 2026 00:00 UTC up to 16 Jan 2027 00:00 UTC). Door 1 is the season's
 * first day and the keepsake wall comes down when the season ends.
 */
const SEASON = CHRISTMAS_2026;
/** The year the default calendar is made for. */
export const ADVENT_DEFAULT_YEAR = new Date(SEASON.from).getUTCFullYear();
/** Door 1 of the default calendar. */
export const ADVENT_DEFAULT_FIRST_DATE = utcDayKey(new Date(SEASON.from));

/**
 * The calendar to show at `now`: the one whose keepsake wall is still up
 * (the earliest, should two overlap). Null outside the season.
 */
export async function currentCalendar(
	now: Date,
	session?: mongoose.ClientSession
): Promise<CalendarDoc | null> {
	return await AdventCalendarModel.findOne(
		{ closesAt: { $gt: now } },
		null,
		session ? { session } : {}
	)
		.sort({ closesAt: 1 })
		.lean<CalendarDoc>();
}

export async function calendarOfYear(
	year: number
): Promise<CalendarDoc | null> {
	return await AdventCalendarModel.findOne({ year }).lean<CalendarDoc>();
}

/**
 * The stored fields of a calendar whose door 1 is on `firstDate`. The
 * keepsake wall stays up `ADVENT_KEEPSAKE_DAYS` after the last door, which for
 * a 1 December calendar is the season's end; the default calendar takes the
 * season's end itself.
 */
export function calendarFields(input: {
	firstDate: string;
	liveAt: Date;
	plan: ResolvedPlan;
	year: number;
}) {
	const { firstDate, liveAt, plan, year } = input;
	const doors = Array.from({ length: ADVENT_DOORS }, (_, i) => ({
		date: addDays(firstDate, i),
		day: i + 1,
		flavour: plan.rewards[i]?.flavour ?? "",
		reward: plan.rewards[i]?.reward ?? [],
	}));
	const last = addDays(firstDate, ADVENT_DOORS - 1);
	return {
		closesAt: dayStart(addDays(last, ADVENT_KEEPSAKE_DAYS)),
		doors,
		liveAt,
		streakReward: [],
		year,
	};
}

export interface EnsureResult {
	created: boolean;
	liveAt?: string;
	/** Legacy item ids the catalogue lacked (those doors pay credits). */
	missingItems?: number[];
	/** The month of Titan Plus was added to the last door of a stored calendar. */
	plusAdded?: true;
	reason?: "exists" | "over";
	year: number;
}

/**
 * Create the 2026 calendar when it does not exist yet (the
 * `advent-ensure-calendar` job calls this; safe to call any number of times).
 * It goes live at once, or on 1 December 00:00 UTC when created earlier, so
 * the doors that passed before it existed are the snowed-in ones. Nothing is
 * created once 25 December has passed.
 */
export async function ensureDefaultCalendar(
	now = new Date()
): Promise<EnsureResult> {
	const year = ADVENT_DEFAULT_YEAR;
	const first = dayStart(ADVENT_DEFAULT_FIRST_DATE);
	const afterLast = dayStart(addDays(ADVENT_DEFAULT_FIRST_DATE, ADVENT_DOORS));
	if (now.getTime() >= afterLast.getTime()) {
		return { created: false, reason: "over", year };
	}
	if (await AdventCalendarModel.exists({ year })) {
		return (await addPlusBonus(year, now))
			? { created: false, plusAdded: true, reason: "exists", year }
			: { created: false, reason: "exists", year };
	}
	const plan = await resolveDefaultPlan();
	const liveAt = now.getTime() > first.getTime() ? now : first;
	try {
		await AdventCalendarModel.create({
			...calendarFields({
				firstDate: ADVENT_DEFAULT_FIRST_DATE,
				liveAt,
				plan,
				year,
			}),
			closesAt: new Date(SEASON.until),
			plusBonusAt: now,
		});
	} catch (error) {
		// Another replica created it between the check and the insert.
		if (isDuplicateKeyError(error)) {
			return { created: false, reason: "exists", year };
		}
		throw error;
	}
	return {
		created: true,
		liveAt: liveAt.toISOString(),
		missingItems: plan.missingItems,
		year,
	};
}

/**
 * The 2026 calendar went live before the last door held a month of Titan Plus
 * (./plan.ts door 25). Add that part to the stored last door, once: the
 * `plusBonusAt` marker is set in the same write, so a staff edit that later
 * changes the door is left alone. A door that already holds Titan Plus or is
 * full (`ADVENT_REWARD_CAPS.parts`) is not touched.
 */
export async function addPlusBonus(year: number, now: Date): Promise<boolean> {
	const result = await AdventCalendarModel.updateOne(
		{
			doors: {
				$elemMatch: {
					day: ADVENT_DOORS,
					[`reward.${ADVENT_REWARD_CAPS.parts - 1}`]: { $exists: false },
					"reward.kind": { $ne: "plus" },
				},
			},
			plusBonusAt: { $exists: false },
			year,
		},
		{
			$push: { "doors.$.reward": { amount: 1, kind: "plus" } },
			$set: { plusBonusAt: now },
		}
	);
	return result.modifiedCount > 0;
}
