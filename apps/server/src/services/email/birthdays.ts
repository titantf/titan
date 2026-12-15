// The birthday email (Designer 2, round 2: Shared/design/titan-emails-1212.md
// section 1). Run by the email-birthdays job every 15 minutes: a player with a
// saved birthday gets that year's birthday hat and then the email, from 09:00
// on their birthday in their own time zone (UTC when none is saved), with the
// same day rule as the birthday badge (`isBirthdayToday`). A run that misses
// 09:00 (a deploy, an outage) catches up later the same local day.
//
// Who: a confirmed address and recap mail on. No saved birthday, no mail: we
// never guess one. The hat is given first, so it really is theirs when the
// mail lands, and the mail goes only when the year has a hat. One mail per
// player and local year (idempotency key `birthday:<userId>:<year>`).
import { birthdayHatName } from "@hype/contracts/flair-birthday";
import { EmailOutboxModel, ProfileModel } from "@hype/db";

import {
	BIRTHDAY_PROJECTION,
	birthdayCandidates,
	birthdayDaysFilter,
	isBirthdayToday,
	localDate,
	type StoredBirthday,
} from "../core/birthday";
import { giveBirthdayHat } from "../flair/birthday";
import { birthdayStats } from "./birthday-stats";
import { emailSendConfig } from "./config";
import { deliveryAddress, enqueueEmail } from "./outbox";
import type { BirthdayData } from "./templates/birthday";
import { KIND_CATEGORY } from "./types";

/** Local hour the birthday email goes out. */
export const BIRTHDAY_SEND_HOUR = 9;

const hourFormatters = new Map<string, Intl.DateTimeFormat>();

/** The hour (0 to 23) at `now` in `timezone` (empty or unknown: UTC). */
export function localHour(now: Date, timezone?: string | null): number {
	const key = timezone || "UTC";
	let f = hourFormatters.get(key);
	if (!f) {
		try {
			f = new Intl.DateTimeFormat("en-US", {
				hour: "numeric",
				hourCycle: "h23",
				timeZone: key,
			});
		} catch {
			return localHour(now, "UTC");
		}
		hourFormatters.set(key, f);
	}
	const hour = f.formatToParts(now).find((p) => p.type === "hour")?.value;
	return Number(hour ?? 0) % 24;
}

/** Whole years from `joinedAt` to `now` (0 before the first anniversary). */
export function yearsSince(
	joinedAt: Date | null | undefined,
	now: Date
): number {
	if (!joinedAt || Number.isNaN(joinedAt.getTime())) {
		return 0;
	}
	let years = now.getUTCFullYear() - joinedAt.getUTCFullYear();
	const before =
		now.getUTCMonth() < joinedAt.getUTCMonth() ||
		(now.getUTCMonth() === joinedAt.getUTCMonth() &&
			now.getUTCDate() < joinedAt.getUTCDate());
	if (before) {
		years -= 1;
	}
	return Math.max(0, years);
}

export interface Candidate {
	avatar?: string;
	birthday?: StoredBirthday | null;
	joinedAt?: Date | null;
	score?: number | null;
	settings?: { timezone?: string | null } | null;
	stats?: { kills?: number | null; roundsWon?: number | null } | null;
	steamId?: string;
	userId?: { toString: () => string } | null;
}

/** What the birthday email reads from a profile. */
export const BIRTHDAY_DATA_PROJECTION = {
	avatar: 1,
	joinedAt: 1,
	score: 1,
	"stats.kills": 1,
	"stats.roundsWon": 1,
	steamId: 1,
} as const;

/** The birthday email data for one player (also used by the staff test send). */
export async function birthdayEmailData(
	row: Omit<Candidate, "birthday" | "settings" | "userId">,
	input: { hatName: string; now: Date; year: number }
): Promise<BirthdayData> {
	const joined =
		row.joinedAt && !Number.isNaN(row.joinedAt.getTime()) ? row.joinedAt : null;
	return {
		avatarUrl: row.avatar || null,
		hatName: input.hatName,
		joinedAt: joined ? joined.toISOString() : null,
		stats: await birthdayStats(row),
		year: input.year,
		yearsOnTitan: yearsSince(joined, input.now),
	};
}

export interface BirthdayRunStats {
	/** Birthdays at or after 09:00 local seen this run. */
	due: number;
	/** Mails written to the outbox this run. */
	queued: number;
	/** Due, but no address, opted out, already sent or no hat this year. */
	skipped: number;
}

export interface BirthdayRunOptions {
	/** Enqueue function (tests swap it to check the hat came first). */
	enqueue?: typeof enqueueEmail;
	now?: Date;
	signal?: AbortSignal;
}

/** Give today's birthday hats and queue the birthday emails that are due. */
export async function sendBirthdayEmails(
	options: BirthdayRunOptions = {}
): Promise<BirthdayRunStats> {
	const now = options.now ?? new Date();
	const enqueue = options.enqueue ?? enqueueEmail;
	const stats: BirthdayRunStats = { due: 0, queued: 0, skipped: 0 };
	// No mail provider: no mail, so no hats either (they come with the mail).
	if (!emailSendConfig()) {
		return stats;
	}
	const rows = await ProfileModel.find(
		birthdayDaysFilter(birthdayCandidates(now))
	)
		.select({
			...BIRTHDAY_PROJECTION,
			...BIRTHDAY_DATA_PROJECTION,
			userId: 1,
		})
		.sort({ _id: 1 })
		.lean<Candidate[]>();
	for (const row of rows) {
		if (options.signal?.aborted) {
			break;
		}
		const timezone = row.settings?.timezone;
		if (
			!(row.userId && row.steamId && isBirthdayToday(row, now)) ||
			localHour(now, timezone) < BIRTHDAY_SEND_HOUR
		) {
			continue;
		}
		stats.due += 1;
		// biome-ignore lint/performance/noAwaitInLoops: one player at a time keeps the job light and lets the abort signal stop it between players
		const sent = await sendOne(row, now, enqueue);
		stats[sent ? "queued" : "skipped"] += 1;
	}
	return stats;
}

async function sendOne(
	row: Candidate,
	now: Date,
	enqueue: typeof enqueueEmail
): Promise<boolean> {
	const userId = String(row.userId);
	const { year } = localDate(now, row.settings?.timezone);
	const idempotencyKey = `birthday:${userId}:${year}`;
	if (await EmailOutboxModel.exists({ idempotencyKey })) {
		return false;
	}
	const target = await deliveryAddress(userId);
	if (!target.ok || target.optOut.includes(KIND_CATEGORY.birthday)) {
		return false;
	}
	const hatName = birthdayHatName(year);
	const hat = hatName ? await giveBirthdayHat(row.steamId ?? "", year) : null;
	if (!(hat && hatName)) {
		return false;
	}
	const data = await birthdayEmailData(row, { hatName, now, year });
	const result = await enqueue({
		data: { ...data },
		idempotencyKey,
		kind: "birthday",
		userId,
	});
	return result.status === "queued";
}
