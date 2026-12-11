// The one notification of the advent calendar: on the evening before the last
// door, players who opened at least 10 doors are told when it opens. There is
// no daily reminder on purpose.
import { ADVENT_REMINDER_MIN_DOORS } from "@hype/contracts/advent-rules";
import type { mongoose } from "@hype/db";
import {
	AdventCalendarModel,
	AdventClaimModel,
	NotificationModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { currentCalendar } from "./calendar";
import { addDays, calendarPhase, lastDate, utcDayKey } from "./rules";

export const LAST_DOOR_NOTIFICATION = {
	message: "The last door opens at 00:00 UTC.",
	title: "Advent calendar",
	type: "advent.last_door",
} as const;

export interface ReminderResult {
	reason?: "no-calendar" | "not-the-eve" | "already-sent";
	sent: number;
}

/**
 * Send the reminder when `now` is on the UTC day before the last door's day.
 * Once per calendar: `reminderSentAt` is claimed in the same transaction that
 * writes the notifications, so a second run (or a second replica) sends
 * nothing.
 */
export async function sendLastDoorReminder(
	now = new Date()
): Promise<ReminderResult> {
	const cal = await currentCalendar(now);
	if (!cal || calendarPhase(cal, now) !== "open") {
		return { reason: "no-calendar", sent: 0 };
	}
	if (addDays(utcDayKey(now), 1) !== lastDate(cal)) {
		return { reason: "not-the-eve", sent: 0 };
	}
	if (cal.reminderSentAt) {
		return { reason: "already-sent", sent: 0 };
	}
	const players = await AdventClaimModel.aggregate<{
		_id: mongoose.Types.ObjectId;
	}>([
		{ $match: { day: { $gte: 1 }, year: cal.year } },
		{ $group: { _id: "$userId", doors: { $sum: 1 } } },
		{ $match: { doors: { $gte: ADVENT_REMINDER_MIN_DOORS } } },
		{ $project: { _id: 1 } },
	]);
	return await withTransaction(async (session) => {
		const claimed = await AdventCalendarModel.updateOne(
			{ _id: cal._id, reminderSentAt: null },
			{ $set: { reminderSentAt: now } },
			{ session }
		);
		if (claimed.modifiedCount !== 1) {
			return { reason: "already-sent" as const, sent: 0 };
		}
		if (players.length > 0) {
			await NotificationModel.insertMany(
				players.map((p) => ({
					category: "system",
					createdAt: now,
					message: LAST_DOOR_NOTIFICATION.message,
					payload: { href: "/advent" },
					recipientId: p._id,
					title: LAST_DOOR_NOTIFICATION.title,
					type: LAST_DOOR_NOTIFICATION.type,
				})),
				{ session }
			);
		}
		return { sent: players.length };
	});
}
