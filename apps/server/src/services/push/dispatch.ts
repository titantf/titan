// Push dispatcher: the central hook between in-app notifications and mobile
// push. Every Notification is created with `push: true` (schema default), so
// every creation path — `notify()` helpers, `NotificationModel.create`,
// `insertMany`, inside or outside transactions — is covered without touching
// the callers. The `push-dispatch` job (every few seconds, single runner via
// the job lock) claims committed rows, applies the recipient's preferences,
// quiet hours and rate limit, and sends. Delivery is best-effort, at most once.
// Push text comes from fixed per-type templates (content.ts), never from the
// notification's own title/message, and only devices whose registering
// session is still live receive it.
import type { PushCategory, PushData } from "@hype/contracts/push";
import type { mongoose } from "@hype/db";
import {
	NotificationModel,
	ProfileModel,
	PushTokenModel,
	RateLimitModel,
	SessionModel,
	UserModel,
} from "@hype/db";

import { linkFor } from "../core/notifications";
import { pushTextFor } from "./content";
import type { ProfilePrefsSource } from "./prefs";
import { pushDecision } from "./prefs";
import type { OutgoingPush, PushClient, SendStats } from "./sender";
import { isPushEnabled, sendPushes } from "./sender";

type ObjectId = mongoose.Types.ObjectId;

/** Notifications older than this are never pushed (a backlog is not news). */
export const PUSH_MAX_AGE_MS = 10 * 60_000;
/** Notifications claimed per run. */
const DISPATCH_BATCH = 500;
/** More pending notifications than this for one user in a run → one summary push. */
export const SUMMARY_THRESHOLD = 3;
/** Per-user push budget (fixed window). */
export const USER_PUSH_LIMIT = 30;
export const USER_PUSH_WINDOW_MS = 60 * 60_000;

interface PendingRow {
	_id: ObjectId;
	category?: string | null;
	createdAt: Date;
	message?: string | null;
	payload?: unknown;
	recipientId: ObjectId;
	title?: string | null;
	type: string;
}

export interface DispatchStats extends SendStats {
	claimed: number;
	expired: number;
	pushes: number;
	skipped: {
		noDevice: number;
		prefs: number;
		quietHours: number;
		rateLimited: number;
	};
}

const emptyStats = (): DispatchStats => ({
	claimed: 0,
	expired: 0,
	failedChunks: 0,
	messages: 0,
	pruned: 0,
	pushes: 0,
	skipped: { noDevice: 0, prefs: 0, quietHours: 0, rateLimited: 0 },
	ticketErrors: 0,
	tickets: 0,
});

/**
 * Take `count` pushes from the user's hourly budget. Returns how many may be
 * sent (0 once the window is spent). Same fixed-window store as `rateLimit()`.
 */
export async function takePushBudget(
	userId: string,
	count: number,
	now = new Date()
): Promise<number> {
	const resetAt = new Date(now.getTime() + USER_PUSH_WINDOW_MS);
	const live = { $gt: ["$resetAt", now] };
	const doc = await RateLimitModel.findOneAndUpdate(
		{ key: `push:u:${userId}` },
		[
			{
				$set: {
					count: { $cond: [live, { $add: ["$count", count] }, count] },
					resetAt: { $cond: [live, "$resetAt", resetAt] },
				},
			},
		],
		{ returnDocument: "after", updatePipeline: true, upsert: true }
	).lean<{ count: number }>();
	const used = doc?.count ?? count;
	const before = used - count;
	return Math.max(0, Math.min(count, USER_PUSH_LIMIT - before));
}

/** Deep link + routing data of one notification. */
export function pushDataFor(
	n: PendingRow,
	viewerSteamId: string | null
): PushData {
	return {
		...(n.category ? { category: n.category as PushCategory } : {}),
		notificationId: String(n._id),
		type: n.type,
		url: linkFor(n, viewerSteamId) ?? "/notifications",
	};
}

/** Claim committed notifications still waiting for push (single runner). */
async function claimPending(now: Date): Promise<{
	expired: number;
	rows: PendingRow[];
}> {
	const cutoff = new Date(now.getTime() - PUSH_MAX_AGE_MS);
	// Rows that waited too long (dispatcher down, imports) are dropped, not pushed.
	const expired = await NotificationModel.updateMany(
		{ createdAt: { $lt: cutoff }, push: true },
		{ $unset: { push: 1 } }
	);
	const rows = await NotificationModel.find({
		createdAt: { $gte: cutoff, $lte: now },
		push: true,
	})
		.sort({ createdAt: 1 })
		.limit(DISPATCH_BATCH)
		.select({
			category: 1,
			createdAt: 1,
			message: 1,
			payload: 1,
			recipientId: 1,
			title: 1,
			type: 1,
		})
		.lean<PendingRow[]>();
	if (rows.length > 0) {
		await NotificationModel.updateMany(
			{ _id: { $in: rows.map((r) => r._id) }, push: true },
			{ $unset: { push: 1 } }
		);
	}
	return { expired: expired.modifiedCount, rows };
}

/** One user's pushes for this run (summary when many arrived at once). */
function buildUserPushes(
	rows: PendingRow[],
	tokens: string[],
	steamId: string | null
): OutgoingPush[] {
	if (rows.length > SUMMARY_THRESHOLD) {
		return [
			{
				body: "Open Hype to see what's new.",
				collapseId: "summary",
				data: { type: "summary", url: "/notifications" },
				title: `You have ${rows.length} new notifications`,
				tokens,
			},
		];
	}
	return rows.map((n) => ({
		// Fixed per-type text: never the message itself (user-written text,
		// other users' names, amounts) on the lock screen — see content.ts.
		...pushTextFor(n),
		collapseId: String(n._id),
		data: pushDataFor(n, steamId),
		tokens,
	}));
}

interface Recipient {
	profile: ProfilePrefsSource | undefined;
	steamId: string | null;
	tokens: string[];
}

const groupBy = <T>(items: T[], key: (item: T) => string) => {
	const out = new Map<string, T[]>();
	for (const item of items) {
		const k = key(item);
		const list = out.get(k);
		if (list) {
			list.push(item);
		} else {
			out.set(k, [item]);
		}
	}
	return out;
};

interface TokenRow {
	_id: ObjectId;
	sessionId?: ObjectId | null;
	token: string;
	userId: ObjectId;
}

/**
 * Tokens whose registering session is still live. A token outlives its
 * session when the device never sent its DELETE (offline sign-out, remote
 * revoke, expiry): those are dropped here so a signed-out phone stops
 * receiving the account's pushes. Legacy rows without a session are skipped
 * (the app re-registers on its next start).
 */
async function liveTokens(tokens: TokenRow[], now: Date): Promise<TokenRow[]> {
	const sessionIds = [
		...new Set(
			tokens.flatMap((t) => (t.sessionId ? [String(t.sessionId)] : []))
		),
	];
	const live = new Set(
		sessionIds.length === 0
			? []
			: (
					await SessionModel.find({
						_id: { $in: sessionIds },
						expiresAt: { $gt: now },
					})
						.select({ _id: 1, userId: 1 })
						.lean<{ _id: ObjectId; userId: ObjectId }[]>()
				).map((s) => `${String(s._id)}:${String(s.userId)}`)
	);
	const keep: TokenRow[] = [];
	const ended: TokenRow[] = [];
	for (const t of tokens) {
		if (!t.sessionId) {
			continue;
		}
		if (live.has(`${String(t.sessionId)}:${String(t.userId)}`)) {
			keep.push(t);
		} else {
			ended.push(t);
		}
	}
	if (ended.length > 0) {
		// Same session id in the filter: a concurrent re-registration wins.
		await PushTokenModel.deleteMany({
			$or: ended.map((t) => ({ _id: t._id, sessionId: t.sessionId })),
		});
	}
	return keep;
}

/** Devices, preferences and identity of the recipients (null = not pushable). */
async function loadRecipients(
	userIds: string[],
	now: Date
): Promise<Map<string, Recipient | null>> {
	const [tokens, profiles, users] = await Promise.all([
		PushTokenModel.find({ userId: { $in: userIds } })
			.select({ sessionId: 1, token: 1, userId: 1 })
			.lean<TokenRow[]>()
			.then((rows) => liveTokens(rows, now)),
		ProfileModel.find({ userId: { $in: userIds } })
			.select({ notificationPrefs: 1, "settings.timezone": 1, userId: 1 })
			.lean<(ProfilePrefsSource & { userId: ObjectId })[]>(),
		UserModel.find({ _id: { $in: userIds } })
			.select({ banned: 1, steamId: 1 })
			.lean<
				{ _id: ObjectId; banned?: boolean | null; steamId?: string | null }[]
			>(),
	]);
	const tokensByUser = groupBy(tokens, (t) => String(t.userId));
	const profileByUser = new Map(profiles.map((p) => [String(p.userId), p]));
	const userById = new Map(users.map((u) => [String(u._id), u]));
	return new Map(
		userIds.map((id) => {
			const user = userById.get(id);
			const userTokens = (tokensByUser.get(id) ?? []).map((t) => t.token);
			return [
				id,
				user && !user.banned && userTokens.length > 0
					? {
							profile: profileByUser.get(id),
							steamId: user.steamId ?? null,
							tokens: userTokens,
						}
					: null,
			];
		})
	);
}

/** Rows this recipient's preferences allow right now (skips counted in stats). */
function allowedRows(
	rows: PendingRow[],
	recipient: Recipient,
	now: Date,
	stats: DispatchStats
): PendingRow[] {
	return rows.filter((row) => {
		const decision = pushDecision(
			recipient.profile,
			row.category ?? "system",
			now
		);
		if (!decision.allowed) {
			if (decision.reason === "quiet_hours") {
				stats.skipped.quietHours += 1;
			} else {
				stats.skipped.prefs += 1;
			}
		}
		return decision.allowed;
	});
}

/**
 * Push every committed, not yet dispatched notification. Filters per user:
 * master switch + category (`notificationPrefs`), quiet hours, registered
 * devices, hourly budget. Idempotent per row (claimed before sending).
 */
export async function dispatchPendingPushes(
	{ now = new Date() }: { now?: Date } = {},
	pushClient?: PushClient
): Promise<DispatchStats> {
	const stats = emptyStats();
	if (!isPushEnabled()) {
		return stats;
	}
	const { expired, rows } = await claimPending(now);
	stats.expired = expired;
	stats.claimed = rows.length;
	if (rows.length === 0) {
		return stats;
	}
	const byUser = groupBy(rows, (row) => String(row.recipientId));
	const recipients = await loadRecipients([...byUser.keys()], now);
	const outgoing: OutgoingPush[] = [];
	for (const [userId, userRows] of byUser) {
		const recipient = recipients.get(userId);
		if (!recipient) {
			stats.skipped.noDevice += userRows.length;
			continue;
		}
		const allowed = allowedRows(userRows, recipient, now, stats);
		if (allowed.length === 0) {
			continue;
		}
		const pushes = buildUserPushes(
			allowed,
			recipient.tokens,
			recipient.steamId
		);
		// biome-ignore lint/performance/noAwaitInLoops: one small upsert per recipient
		const budget = await takePushBudget(userId, pushes.length, now);
		stats.skipped.rateLimited += pushes.length - budget;
		outgoing.push(...pushes.slice(0, budget));
	}
	stats.pushes = outgoing.length;
	const sent = await sendPushes(outgoing, pushClient);
	return { ...stats, ...sent, skipped: stats.skipped };
}
