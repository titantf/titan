// The birthday hat and email (Designer 2, round 2: Shared/design/
// titan-emails-1212.md section 1). Run by the email-birthdays job every 15
// minutes: a player with a saved birthday gets that year's birthday hat and
// then the email, from 09:00 on their birthday in their own time zone (UTC
// when none is saved), with the same day rule as the birthday badge
// (`isBirthdayToday`). A run that misses 09:00 (a deploy, an outage) catches
// up later the same local day.
//
// The hat: every player with a saved birthday, once a year (#532). The mail:
// only with a confirmed address and recap mail on, and not while banned;
// everyone else is told about the hat by a notification. No saved birthday, nothing: we never guess one.
// The hat is given first, so it really is theirs when the mail lands, and the
// mail goes only when the year has a hat. One mail per player and local year
// (idempotency key `birthday:<userId>:<year>`).
import { birthdayHatName } from "@hype/contracts/flair-birthday";
import { EmailOutboxModel, ProfileModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { Failures } from "../../lib/failures";
import { birthdayHatNotice, birthdayNotify } from "../birthday-gifts/notices";
import {
	BIRTHDAY_PROJECTION,
	birthdayCandidates,
	birthdayDaysFilter,
	isBirthdayToday,
	localDate,
	type StoredBirthday,
} from "../core/birthday";
import { joinDateOrNull } from "../core/join-date";
import { SHOWN_LEVEL_FIELDS, type ShownLevelSource } from "../core/shown-level";
import { giveBirthdayHat } from "../flair/birthday";
import { bannedUserIds } from "./banned";
import { birthdayStats } from "./birthday-stats";
import { emailSendingEnabled } from "./config";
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

export interface Candidate extends ShownLevelSource {
	avatar?: string;
	birthday?: StoredBirthday | null;
	joinedAt?: Date | null;
	settings?: { timezone?: string | null } | null;
	stats?: { kills?: number | null; roundsWon?: number | null } | null;
	steamId?: string;
	userId?: { toString: () => string } | null;
}

/** What the birthday email reads from a profile. */
export const BIRTHDAY_DATA_PROJECTION = {
	...SHOWN_LEVEL_FIELDS,
	avatar: 1,
	joinedAt: 1,
	"stats.kills": 1,
	"stats.roundsWon": 1,
	steamId: 1,
} as const;

/** The birthday email data for one player (also used by the staff test send). */
export async function birthdayEmailData(
	row: Omit<Candidate, "birthday" | "settings" | "userId">,
	input: { hatName: string; now: Date; year: number }
): Promise<BirthdayData> {
	const joined = joinDateOrNull(row.joinedAt);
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
	/** Birthday hats given this run (once per player and year). */
	hats: number;
	/** Mails written to the outbox this run. */
	queued: number;
	/** Due, but no address, opted out, already sent or no hat this year. */
	skipped: number;
}

export interface BirthdayRunOptions {
	/** Enqueue function (tests swap it to check the hat came first). */
	enqueue?: typeof enqueueEmail;
	/** Whether a mail provider is set up (tests switch it off). */
	mailOn?: boolean;
	now?: Date;
	signal?: AbortSignal;
}

interface MailRun {
	enqueue: typeof enqueueEmail;
	mailOn: boolean;
	now: Date;
}

/**
 * Give today's birthday hats and queue the birthday emails that are due. A
 * player who fails is passed over, and the next run tries them again (#6140).
 */
export async function sendBirthdayEmails(
	options: BirthdayRunOptions = {}
): Promise<BirthdayRunStats> {
	const now = options.now ?? new Date();
	const run: MailRun = {
		enqueue: options.enqueue ?? enqueueEmail,
		mailOn: options.mailOn ?? emailSendingEnabled(),
		now,
	};
	const stats: BirthdayRunStats = { due: 0, hats: 0, queued: 0, skipped: 0 };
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
	const failures = new Failures();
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
		const done = await failures.run(
			{ action: "email.birthday_failed", userId: String(row.userId) },
			() => celebrate(row, run)
		);
		stats.hats += done?.hat ? 1 : 0;
		stats[done?.mail ? "queued" : "skipped"] += 1;
	}
	failures.throwIfAny("birthdays could not be celebrated");
	return stats;
}

/** True when this player can get the birthday email. */
async function takesMail(userId: string, now: Date): Promise<boolean> {
	const target = await deliveryAddress(userId);
	if (!target.ok || target.optOut.includes(KIND_CATEGORY.birthday)) {
		return false;
	}
	return !(await bannedUserIds([userId], now)).has(userId);
}

/**
 * The hat for a player who gets no email, saved together with the
 * notification about it: a run that fails gives neither, so the next one
 * gives both (#6445). True when the hat is new.
 */
const giveHatAndTell = (
	row: Candidate,
	{ hatName, year }: { hatName: string; year: number }
): Promise<boolean> =>
	withTransaction(async (session) => {
		const hat = await giveBirthdayHat(row.steamId ?? "", year, session);
		if (!hat?.isNew) {
			return false;
		}
		await birthdayNotify(
			[birthdayHatNotice(String(row.userId), { hatName, year })],
			session
		);
		return true;
	});

/** One player's hat, then the email or, without one, the notification. */
async function celebrate(
	row: Candidate,
	{ enqueue, mailOn, now }: MailRun
): Promise<{ hat: boolean; mail: boolean }> {
	const userId = String(row.userId);
	const { year } = localDate(now, row.settings?.timezone);
	const hatName = birthdayHatName(year);
	if (!hatName) {
		return { hat: false, mail: false };
	}
	const idempotencyKey = `birthday:${userId}:${year}`;
	if (await EmailOutboxModel.exists({ idempotencyKey })) {
		return { hat: false, mail: false };
	}
	if (!(mailOn && (await takesMail(userId, now)))) {
		return { hat: await giveHatAndTell(row, { hatName, year }), mail: false };
	}
	const hat = await giveBirthdayHat(row.steamId ?? "", year);
	if (!hat) {
		return { hat: false, mail: false };
	}
	const data = await birthdayEmailData(row, { hatName, now, year });
	const result = await enqueue({
		data: { ...data },
		idempotencyKey,
		kind: "birthday",
		userId,
	});
	return { hat: hat.isNew, mail: result.status === "queued" };
}
