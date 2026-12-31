// Daily digest email (opt-in, Settings → General → Email). Run by the
// email-digest job every 15 minutes: a player who turned the digest on gets,
// from 08:00 in their own time zone (UTC when none is saved), one mail with
// the notifications they have not read since the digest of the day before (the
// last 24 hours without one), one section per switch that is on: the same
// switch the notification has in a browser and on a phone. Nothing unread or
// banned, no mail.
// A run that misses 08:00 (a deploy, an outage) catches up until noon local.
// One mail per player and local day (idempotency key
// `daily-digest:<userId>:<yyyy-mm-dd>`).
import { stripNameTags } from "@hype/contracts/colour-codes";
import { EMAIL_TOPICS, type EmailTopic } from "@hype/contracts/email-prefs";
import {
	EmailAddressModel,
	EmailOutboxModel,
	NotificationModel,
	ProfileModel,
} from "@hype/db";

import { Failures } from "../../lib/failures";
import { localDate } from "../core/birthday";
import { switchCategoryOf } from "../push/prefs";
import { bannedUserIds } from "./banned";
import { localHour } from "./birthdays";
import { emailSendConfig } from "./config";
import { enqueueEmail } from "./outbox";
import { emailTargetOn } from "./prefs";
import {
	type DailyDigestData,
	DIGEST_ITEMS_PER_SECTION,
} from "./templates/digest";

/** Local hour the digest goes out, and the hour catch-up stops. */
export const DIGEST_SEND_HOUR = 8;
const DIGEST_LAST_HOUR = 12;
/** How far back a digest looks when there was none the day before. */
const DIGEST_WINDOW_MS = 24 * 60 * 60_000;
/** Unread rows read per player at most (the counts stop there too). */
const ROWS_MAX = 500;
const ITEM_TEXT_MAX = 200;
const WHITESPACE = /\s+/g;

export interface DigestRunStats {
	/** Players with the digest on whose local morning it is. */
	due: number;
	/** Mails written to the outbox this run. */
	queued: number;
	/** Due, but already sent today, nothing unread or no confirmed address. */
	skipped: number;
}

export interface DigestRunOptions {
	enqueue?: typeof enqueueEmail;
	now?: Date;
	signal?: AbortSignal;
}

interface Subscriber {
	optIn?: string[];
	optOut?: string[];
	userId: { toString: () => string };
}

const pad = (n: number) => String(n).padStart(2, "0");

interface DigestRow {
	category?: string;
	message?: string;
	title?: string;
	type: string;
}

const plainLine = (text: string | undefined): string =>
	stripNameTags(text).replace(WHITESPACE, " ").trim();

/**
 * One notification as a line of the digest. Who or what can stand in either
 * part ("New Reply" / "Ann replied ...", "You have a present from Ann" / "It is
 * in your inventory."), so the line has both.
 */
function itemText({ message, title }: DigestRow): string {
	const parts = new Set([plainLine(title), plainLine(message)]);
	const line = [...parts].filter(Boolean).join(": ");
	return line.length > ITEM_TEXT_MAX
		? `${line.slice(0, ITEM_TEXT_MAX - 1).trimEnd()}…`
		: line;
}

/** The digest for one player since `since`, or null when nothing is unread. */
export async function digestData(
	userId: string,
	topics: readonly EmailTopic[],
	since: Date
): Promise<DailyDigestData | null> {
	if (topics.length === 0) {
		return null;
	}
	const rows = await NotificationModel.find({
		createdAt: { $gt: since },
		read: false,
		recipientId: userId,
	})
		.select({ category: 1, message: 1, title: 1, type: 1 })
		.sort({ createdAt: -1 })
		.limit(ROWS_MAX)
		.lean<DigestRow[]>();
	const sections: DailyDigestData["sections"] = [];
	for (const category of topics) {
		// Not the stored category: a like in the forum obeys the Activity switch.
		const mine = rows.filter((r) => switchCategoryOf(r) === category);
		const items = mine
			.map(itemText)
			.filter(Boolean)
			.slice(0, DIGEST_ITEMS_PER_SECTION);
		if (items.length > 0) {
			sections.push({ category, count: mine.length, items });
		}
	}
	return sections.length > 0 ? { sections } : null;
}

/** Queue the daily digests that are due. */
export async function sendDailyDigests(
	options: DigestRunOptions = {}
): Promise<DigestRunStats> {
	const now = options.now ?? new Date();
	const enqueue = options.enqueue ?? enqueueEmail;
	const stats: DigestRunStats = { due: 0, queued: 0, skipped: 0 };
	if (!emailSendConfig()) {
		return stats;
	}
	const subscribers = await EmailAddressModel.find({
		optIn: "digest",
		verifiedAt: { $ne: null },
	})
		.select({ optIn: 1, optOut: 1, userId: 1 })
		.sort({ _id: 1 })
		.lean<Subscriber[]>();
	if (subscribers.length === 0) {
		return stats;
	}
	const profiles = await ProfileModel.find({
		userId: { $in: subscribers.map((s) => String(s.userId)) },
	})
		.select({ "settings.timezone": 1, userId: 1 })
		.lean<
			{
				settings?: { timezone?: string | null } | null;
				userId?: { toString: () => string };
			}[]
		>();
	const zones = new Map(
		profiles.map((p) => [String(p.userId), p.settings?.timezone ?? ""])
	);
	const banned = await bannedUserIds(
		subscribers.map((s) => String(s.userId)),
		now
	);
	const failures = new Failures();
	for (const row of subscribers) {
		if (options.signal?.aborted) {
			break;
		}
		const userId = String(row.userId);
		if (banned.has(userId)) {
			continue;
		}
		const timezone = zones.get(userId) ?? "";
		const hour = localHour(now, timezone);
		if (hour < DIGEST_SEND_HOUR || hour >= DIGEST_LAST_HOUR) {
			continue;
		}
		stats.due += 1;
		// biome-ignore lint/performance/noAwaitInLoops: one player at a time keeps the job light and lets the abort signal stop it between players
		const sent = await failures.run(
			{ action: "email.digest_failed", userId },
			() => sendOne(row, userId, timezone, now, enqueue)
		);
		stats[sent ? "queued" : "skipped"] += 1;
	}
	failures.throwIfAny("daily digests could not be queued");
	return stats;
}

const digestKey = (userId: string, at: Date, timezone: string) => {
	const { day, month, year } = localDate(at, timezone);
	return `daily-digest:${userId}:${year}-${pad(month)}-${pad(day)}`;
};

/**
 * Where a digest starts: at the one of the day before, so a mail that went out
 * later or earlier than today's repeats nothing and leaves nothing out.
 */
async function digestStart(
	userId: string,
	timezone: string,
	now: Date
): Promise<Date> {
	const dayBefore = new Date(now.getTime() - DIGEST_WINDOW_MS);
	const last = await EmailOutboxModel.findOne({
		idempotencyKey: digestKey(userId, dayBefore, timezone),
		// Given up on: the player never got it.
		status: { $ne: "failed" },
	})
		.select({ createdAt: 1 })
		.lean<{ createdAt?: Date }>();
	return last?.createdAt ?? dayBefore;
}

async function sendOne(
	row: Subscriber,
	userId: string,
	timezone: string,
	now: Date,
	enqueue: typeof enqueueEmail
): Promise<boolean> {
	const idempotencyKey = digestKey(userId, now, timezone);
	if (await EmailOutboxModel.exists({ idempotencyKey })) {
		return false;
	}
	const topics = EMAIL_TOPICS.filter((t) => emailTargetOn(row, t));
	const data = await digestData(
		userId,
		topics,
		await digestStart(userId, timezone, now)
	);
	if (!data) {
		return false;
	}
	const result = await enqueue({
		data: { ...data },
		idempotencyKey,
		kind: "daily-digest",
		userId,
	});
	return result.status === "queued";
}
