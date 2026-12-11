// Advent calendar demo: a calendar around today, so the walk-through players
// show every door state whatever the date is (the server has no test clock,
// so "today" is the real UTC day).
//
//   door 12 is today; doors 13 to 25 are still to come
//   the calendar "went live" 4 days ago at 00:00 UTC:
//     doors 1 to 7 are snowed in (dated before that day)
//     doors 8 to 11 came after it (opened or missed)
//
// The doors hold the default plan (services/advent/plan.ts). In this demo
// their dates are not 1 to 25 December: door 1 is 11 days ago.
//
//   u06 Pyrolysis      today ready (34 min). Opened 8, 9 and 11, missed 10,
//                      dug out 1 and 2, and can dig out 3.
//   u07 Sir Sandvich   today not enough play (18 of 30 min). Opened 8 to 11.
//   u08 Kritzkrieg     opened today's door already (through the API).
//   u39 Newbie Nate    under 5 hours of total play, today ready: opening
//                      door 12 (a chest) pays the 5.00 credits instead.
//
// Play time has no API a website user can call (game servers write it), so
// the day buckets and totals are written with the models. Past doors cannot
// be opened through the API either (that is the rule), so they are opened
// with the service and a past clock: the same code that pays a real opening.
import {
	AdventCalendarModel,
	AdventClaimModel,
	GamePlaytimeDayModel,
	ServerPlaytimeModel,
} from "@hype/db";

import {
	ADVENT_DEFAULT_YEAR,
	calendarFields,
} from "../../../services/advent/calendar";
import { openDoor } from "../../../services/advent/open";
import { resolveDefaultPlan } from "../../../services/advent/plan";
import {
	addDays,
	DAY_MS,
	dayStart,
	utcDayKey,
} from "../../../services/advent/rules";
import type { Seeder, SeedUser } from "../context";

const TODAY_DOOR = 12;
const LIVE_DAYS_AGO = 4;
const MINUTE = 60;
const HOUR = 3600;

async function setPlayed(user: SeedUser, day: string, seconds: number) {
	await GamePlaytimeDayModel.updateOne(
		{ day, steamId: user.steamId },
		{
			$set: {
				afk: 0,
				expiresAt: new Date(dayStart(day).getTime() + 40 * DAY_MS),
				red: seconds,
				total: seconds,
				userId: user.id,
			},
		},
		{ upsert: true }
	);
}

async function setTotal(user: SeedUser, seconds: number) {
	await ServerPlaytimeModel.updateOne(
		{ steamId: user.steamId },
		{ $set: { red: seconds, total: seconds, userId: user.id } },
		{ upsert: true }
	);
}

export async function seedAdvent(s: Seeder): Promise<void> {
	const now = new Date();
	const today = utcDayKey(now);
	/** UTC day of door `n`. */
	const dateOf = (door: number) => addDays(today, door - TODAY_DOOR);
	/** 20:00 UTC on the day of door `n` (a moment inside that day). */
	const eveningOf = (door: number) =>
		new Date(dayStart(dateOf(door)).getTime() + 20 * HOUR * 1000);

	await AdventClaimModel.deleteMany({});
	await AdventCalendarModel.deleteMany({});
	const plan = await resolveDefaultPlan();
	await AdventCalendarModel.create(
		calendarFields({
			firstDate: dateOf(1),
			liveAt: dayStart(addDays(today, -LIVE_DAYS_AGO)),
			plan,
			// In 2026 this takes the place of the real calendar, so the
			// `advent-ensure-calendar` job does not add a second one.
			year: Math.max(ADVENT_DEFAULT_YEAR, now.getUTCFullYear()),
		})
	);
	if (plan.missingItems.length > 0) {
		s.log(`! advent: catalogue lacks items ${plan.missingItems.join(", ")}`);
	}

	const ready = s.user("u06");
	const short = s.user("u07");
	const done = s.user("u08");
	const newcomer = s.user("u39");
	const viewer = (u: SeedUser) => ({ steamId: u.steamId, userId: u.id });

	await setTotal(ready, 60 * HOUR);
	await setTotal(short, 120 * HOUR);
	await setTotal(done, 35 * HOUR);
	await setTotal(newcomer, 2 * HOUR);

	// Pyrolysis: played on three of the four days since it went live.
	for (const [door, minutes] of [
		[8, 45],
		[9, 50],
		[11, 40],
	] as const) {
		await setPlayed(ready, dateOf(door), minutes * MINUTE);
	}
	// Day by day: that day's own door, and one snowed-in door on two of them.
	await openDoor(viewer(ready), 8, eveningOf(8));
	await openDoor(viewer(ready), 1, eveningOf(8));
	await openDoor(viewer(ready), 9, eveningOf(9));
	await openDoor(viewer(ready), 2, eveningOf(9));
	await openDoor(viewer(ready), 11, eveningOf(11));
	await setPlayed(ready, today, 34 * MINUTE);

	// Sir Sandvich: every door since it went live, short of play today.
	for (const door of [8, 9, 10, 11]) {
		await setPlayed(short, dateOf(door), 65 * MINUTE);
		await openDoor(viewer(short), door, eveningOf(door));
	}
	await setPlayed(short, today, 18 * MINUTE);

	// Kritzkrieg opens today's door the way a player does.
	await setPlayed(done, today, 47 * MINUTE);
	// A fresh key per run: the claims were just deleted, so a replay of an
	// earlier run's stored answer would leave the door shut.
	await s.call(done, "POST", `/advent/doors/${TODAY_DOOR}/open`, undefined, {
		key: `advent:${done.key}:${now.toISOString()}`,
	});

	// Newbie Nate can open today's door and gets the consolation.
	await setPlayed(newcomer, today, 31 * MINUTE);
}
