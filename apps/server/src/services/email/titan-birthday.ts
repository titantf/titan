// Titan's birthday email (templates/titan-birthday.ts). Titan was founded on
// 10 November 2015 (@hype/contracts/flair-titan-birthday); in its birthday
// week (10 to 16 November, UTC) the email-titan-birthday job gives every
// player with a confirmed address and news mail on, who is not banned, that
// year's Titan hat and then the email. Outside the week, or in a year without a hat, it does
// nothing: the first mail goes on 10 November 2027.
//
// When: from 09:00 local on 10 November (UTC when no time zone is saved), and
// from 11 November (UTC) for everyone the first day missed. One mail per
// player and year (idempotency key `titan-birthday:<userId>:<year>`).
import {
	TITAN_BIRTHDAY,
	titanBirthdayNow,
	titanBirthdayStart,
	titanHatName,
} from "@hype/contracts/flair-titan-birthday";
import {
	EmailAddressModel,
	EmailOutboxModel,
	ProfileModel,
	ServerPlaytimeModel,
} from "@hype/db";

import { Failures } from "../../lib/failures";
import { localDate } from "../core/birthday";
import { joinDateOrNull } from "../core/join-date";
import { giveTitanHat } from "../flair/titan-birthday";
import { countryCode } from "../stats/countries";
import { bannedUserIds } from "./banned";
import { BIRTHDAY_SEND_HOUR, localHour } from "./birthdays";
import { emailSendConfig } from "./config";
import { enqueueEmail } from "./outbox";
import { emailTargetOn } from "./prefs";
import type { TitanBirthdayStats } from "./templates/titan-birthday";

const DAY_MS = 86_400_000;
const HOUR = 3600;

/**
 * Whether the mail is due at `now` for a player in `timezone`, inside the
 * birthday week of `year`: from 09:00 local on 10 November, from the start
 * of the week for a time zone already past that day, and from 11 November
 * (UTC) for everyone.
 */
export function titanBirthdayDue(
	now: Date,
	year: number,
	timezone?: string | null
): boolean {
	const start = titanBirthdayStart(year);
	const t = now.getTime();
	if (t < start) {
		return false;
	}
	if (t >= start + DAY_MS) {
		return true;
	}
	// In the first UTC day the local date is 9, 10 or 11 November.
	const local = localDate(now, timezone);
	const { day, month } = TITAN_BIRTHDAY;
	if (local.month !== month || local.day !== day) {
		return local.month === month && local.day > day;
	}
	return localHour(now, timezone) >= BIRTHDAY_SEND_HOUR;
}

/** Titan's own all-time numbers; a count that is 0 drops its tile. */
export async function titanBirthdayStats(): Promise<TitanBirthdayStats> {
	const [players, countryValues, hours] = await Promise.all([
		ProfileModel.estimatedDocumentCount(),
		ProfileModel.distinct("country"),
		ServerPlaytimeModel.aggregate<{ total?: number }>([
			{ $group: { _id: null, total: { $sum: "$total" } } },
		]),
	]);
	const countries = new Set(
		countryValues.map((c) => countryCode(String(c))).filter(Boolean)
	);
	const whole = (n: number) => (n > 0 ? Math.floor(n) : null);
	return {
		countries: whole(countries.size),
		hours: whole((hours[0]?.total ?? 0) / HOUR),
		players: whole(players),
		rounds: null,
	};
}

interface Subscriber {
	optIn?: string[];
	optOut?: string[];
	userId: { toString: () => string };
}

interface Player {
	avatar?: string;
	joinedAt?: Date | null;
	settings?: { timezone?: string | null } | null;
	steamId?: string;
	userId?: { toString: () => string } | null;
}

export interface TitanBirthdayRunStats {
	due: number;
	queued: number;
	skipped: number;
}

export interface TitanBirthdayRunOptions {
	enqueue?: typeof enqueueEmail;
	now?: Date;
	signal?: AbortSignal;
}

const keyOf = (userId: string, year: number) =>
	`titan-birthday:${userId}:${year}`;

/** Give this year's Titan hats and queue the Titan birthday emails that are due. */
export async function sendTitanBirthdayEmails(
	options: TitanBirthdayRunOptions = {}
): Promise<TitanBirthdayRunStats> {
	const now = options.now ?? new Date();
	const enqueue = options.enqueue ?? enqueueEmail;
	const stats: TitanBirthdayRunStats = { due: 0, queued: 0, skipped: 0 };
	const week = titanBirthdayNow(now.getTime());
	const hatName = week ? titanHatName(week.year) : null;
	if (!(week && hatName && emailSendConfig())) {
		return stats;
	}
	const { year } = week;
	const subscribers = (
		await EmailAddressModel.find({ verifiedAt: { $ne: null } })
			.select({ optIn: 1, optOut: 1, userId: 1 })
			.sort({ _id: 1 })
			.lean<Subscriber[]>()
	).filter((s) => emailTargetOn(s, "news"));
	const sent = new Set(
		(
			await EmailOutboxModel.find({
				idempotencyKey: {
					$in: subscribers.map((s) => keyOf(String(s.userId), year)),
				},
			})
				.select({ idempotencyKey: 1 })
				.lean<{ idempotencyKey: string }[]>()
		).map((r) => r.idempotencyKey)
	);
	const open = subscribers.filter(
		(s) => !sent.has(keyOf(String(s.userId), year))
	);
	if (open.length === 0) {
		return stats;
	}
	const players = await ProfileModel.find({
		userId: { $in: open.map((s) => String(s.userId)) },
	})
		.select({
			avatar: 1,
			joinedAt: 1,
			"settings.timezone": 1,
			steamId: 1,
			userId: 1,
		})
		.lean<Player[]>();
	const byUser = new Map(players.map((p) => [String(p.userId), p]));
	const banned = await bannedUserIds(
		open.map((s) => String(s.userId)),
		now
	);
	const due = open.flatMap((row) => {
		const player = byUser.get(String(row.userId));
		return player?.steamId &&
			!banned.has(String(row.userId)) &&
			titanBirthdayDue(now, year, player.settings?.timezone)
			? [{ player, userId: String(row.userId) }]
			: [];
	});
	if (due.length === 0) {
		return stats;
	}
	const numbers = await titanBirthdayStats();
	const mail = { enqueue, hatName, now, numbers, year };
	const failures = new Failures();
	for (const { player, userId } of due) {
		if (options.signal?.aborted) {
			break;
		}
		stats.due += 1;
		// biome-ignore lint/performance/noAwaitInLoops: one player at a time keeps the job light and lets the abort signal stop it between players
		const queued = await failures.run(
			{ action: "email.titan_birthday_failed", userId },
			() => sendOne(player, userId, mail)
		);
		stats[queued ? "queued" : "skipped"] += 1;
	}
	failures.throwIfAny("Titan birthday emails could not be queued");
	return stats;
}

/** The hat first, then the mail; true when the mail was queued. */
async function sendOne(
	player: Player,
	userId: string,
	mail: {
		enqueue: typeof enqueueEmail;
		hatName: string;
		now: Date;
		numbers: TitanBirthdayStats;
		year: number;
	}
): Promise<boolean> {
	const hat = await giveTitanHat(player.steamId ?? "", mail.year, mail.now);
	if (!hat) {
		return false;
	}
	const joined = joinDateOrNull(player.joinedAt)?.toISOString() ?? null;
	const result = await mail.enqueue({
		data: {
			avatarUrl: player.avatar || null,
			hatName: mail.hatName,
			joinedAt: joined,
			stats: mail.numbers,
			year: mail.year,
		},
		idempotencyKey: keyOf(userId, mail.year),
		kind: "titan-birthday",
		userId,
	});
	return result.status === "queued";
}
