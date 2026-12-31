// Push dispatcher: the central hook between in-app notifications and push to
// the phone app and to browsers (./web-dispatch.ts, #1532). Every Notification
// is created with `push: true` (schema default), so every creation path —
// `notify()` helpers, `NotificationModel.create`, `insertMany`, inside or
// outside transactions — is covered without touching the callers. The
// `push-dispatch` job (every few seconds, single runner via the job lock)
// claims committed rows, applies the recipient's preferences, quiet hours and
// rate limit, and sends. Delivery is best-effort, at most once.
// Phone text comes from fixed per-type templates (content.ts), never from the
// notification's own title/message, and only devices whose registering
// session is still live receive it.
import type { PushCategory, PushData } from "@hype/contracts/push";
import {
	type mongoose,
	NotificationModel,
	ProfileModel,
	PushTokenModel,
	SessionModel,
	UserModel,
	WebPushSubscriptionModel,
} from "@hype/db";
import { userMirrorBanned } from "@hype/db/lib/bans";

import { linkFor } from "../core/notifications";
import { takeBudget } from "./budget";
import { pushTextFor } from "./content";
import {
	deliveryDecision,
	type ProfilePrefsSource,
	resolvePrefs,
} from "./prefs";
import {
	isPushEnabled,
	type OutgoingPush,
	type PushClient,
	type SendStats,
	sendPushes,
} from "./sender";
import {
	audibleBrowsers,
	buildWebMessages,
	type OutgoingWebPush,
	runningLaunchers,
	sendWebPushes,
	type WebPushRow,
	type WebPushStats,
} from "./web-dispatch";
import { type VapidKeys, vapidKeys, type WebPushFetch } from "./web-push";

type ObjectId = mongoose.Types.ObjectId;

/** Notifications older than this are never pushed (a backlog is not news). */
export const PUSH_MAX_AGE_MS = 10 * 60_000;
/** Notifications claimed at once; a run goes on until none wait (#5400). */
const DISPATCH_BATCH = 500;
/**
 * A run claims nothing new after this long, so its last batch is sent well
 * inside the job's time limit: a claimed row is never tried again.
 */
const CLAIM_FOR_MS = 35_000;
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
	read?: boolean | null;
	recipientId: ObjectId;
	title?: string | null;
	type: string;
}

export interface DispatchStats extends SendStats, WebPushStats {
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
	webGone: 0,
	webSent: 0,
});

/** Take `count` pushes from the user's hourly budget; returns how many may be sent. */
export const takePushBudget = (
	userId: string,
	count: number,
	now = new Date()
): Promise<number> =>
	takeBudget(
		`push:u:${userId}`,
		count,
		{ limit: USER_PUSH_LIMIT, windowMs: USER_PUSH_WINDOW_MS },
		now
	);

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

const cutoffOf = (now: Date) => new Date(now.getTime() - PUSH_MAX_AGE_MS);

/** Rows that waited too long (dispatcher down, imports) are dropped, not pushed. */
async function dropExpired(now: Date): Promise<number> {
	const expired = await NotificationModel.updateMany(
		{ createdAt: { $lt: cutoffOf(now) }, push: true },
		{ $unset: { push: 1 } }
	);
	return expired.modifiedCount;
}

/** Claim committed notifications still waiting for push (single runner). */
async function claimPending(now: Date, batch: number): Promise<PendingRow[]> {
	const rows = await NotificationModel.find({
		createdAt: { $gte: cutoffOf(now), $lte: now },
		push: true,
	})
		.sort({ createdAt: 1 })
		.limit(batch)
		.select({
			category: 1,
			createdAt: 1,
			message: 1,
			payload: 1,
			read: 1,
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
	return rows;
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
				body: "Open titan.tf to see what's new.",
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
	/** Browsers that may show it now (none while the launcher does). */
	browsers: WebPushRow[];
	profile: ProfilePrefsSource | undefined;
	steamId: string | null;
	/** Phones; none while the "Phone app" switch is off. */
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

interface DeviceRow {
	_id: ObjectId;
	sessionId?: ObjectId | null;
	userId: ObjectId;
}

interface TokenRow extends DeviceRow {
	/** Removed by the player from another device: never pushed to. */
	removedAt?: Date | null;
	token: string;
}

/** Same session id in the filter: a concurrent re-registration wins. */
const endedFilter = (ended: DeviceRow[]) => ({
	$or: ended.map((t) => ({ _id: t._id, sessionId: t.sessionId })),
});

/**
 * Devices (phones, browsers) whose registering session is still live. A row
 * outlives its session when the device never signed off (offline sign-out,
 * remote revoke, expiry): those are dropped here so a signed-out device stops
 * receiving the account's pushes. Legacy rows without a session are skipped
 * (the app re-registers on its next start).
 */
async function liveDevices<T extends DeviceRow>(
	tokens: T[],
	now: Date,
	forget: (ended: T[]) => Promise<unknown>
): Promise<T[]> {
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
	const keep: T[] = [];
	const ended: T[] = [];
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
		await forget(ended);
	}
	return keep;
}

/** Devices, preferences and identity of the recipients (null = not pushable). */
async function loadRecipients(
	userIds: string[],
	now: Date,
	webOn: boolean
): Promise<Map<string, Recipient | null>> {
	const [tokens, browsers, launchers, profiles, users] = await Promise.all([
		PushTokenModel.find({ userId: { $in: userIds } })
			.select({ removedAt: 1, sessionId: 1, token: 1, userId: 1 })
			.lean<TokenRow[]>()
			.then((rows) =>
				liveDevices(rows, now, (ended) =>
					PushTokenModel.deleteMany(endedFilter(ended))
				)
			)
			.then((phones) => phones.filter((phone) => !phone.removedAt)),
		webOn
			? WebPushSubscriptionModel.find({ userId: { $in: userIds } })
					.select({ shown: 0 })
					.lean<WebPushRow[]>()
					.then((rows) =>
						liveDevices(rows, now, (ended) =>
							WebPushSubscriptionModel.deleteMany(endedFilter(ended))
						)
					)
			: [],
		webOn ? runningLaunchers(userIds, now) : new Set<string>(),
		ProfileModel.find({ userId: { $in: userIds } })
			.select({ notificationPrefs: 1, "settings.timezone": 1, userId: 1 })
			.lean<(ProfilePrefsSource & { userId: ObjectId })[]>(),
		UserModel.find({ _id: { $in: userIds } })
			.select({ banExpires: 1, banned: 1, movedAt: 1, steamId: 1 })
			.lean<
				(Parameters<typeof userMirrorBanned>[0] & {
					_id: ObjectId;
					steamId?: string | null;
				})[]
			>(),
	]);
	const tokensByUser = groupBy(tokens, (t) => String(t.userId));
	const browsersByUser = groupBy(browsers, (b) => String(b.userId));
	const profileByUser = new Map(profiles.map((p) => [String(p.userId), p]));
	const userById = new Map(users.map((u) => [String(u._id), u]));
	return new Map(
		userIds.map((id) => {
			const user = userById.get(id);
			const userTokens = (tokensByUser.get(id) ?? []).map((t) => t.token);
			const userBrowsers = browsersByUser.get(id) ?? [];
			if (
				!user ||
				userMirrorBanned(user, now) ||
				userTokens.length + userBrowsers.length === 0
			) {
				return [id, null];
			}
			const profile = profileByUser.get(id);
			const prefs = resolvePrefs(profile?.notificationPrefs);
			return [
				id,
				{
					browsers: audibleBrowsers(userBrowsers, launchers, prefs.launcher),
					profile,
					steamId: user.steamId ?? null,
					tokens: prefs.push ? userTokens : [],
				},
			];
		})
	);
}

/**
 * Rows this recipient's preferences allow right now (skips counted in stats).
 * With no place left (phone app off, launcher shows them) nothing is allowed.
 */
function allowedRows(
	rows: PendingRow[],
	recipient: Recipient,
	now: Date,
	stats: DispatchStats
): PendingRow[] {
	if (recipient.tokens.length + recipient.browsers.length === 0) {
		stats.skipped.prefs += rows.length;
		return [];
	}
	return rows.filter((row) => {
		const decision = deliveryDecision(recipient.profile, row, now);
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

/** Filter and send one claimed batch, counted in `stats`. */
async function sendBatch(
	rows: PendingRow[],
	{
		now,
		pushClient,
		vapid,
		webFetch,
	}: {
		now: Date;
		pushClient: PushClient | undefined;
		vapid: VapidKeys | null;
		webFetch: WebPushFetch | undefined;
	},
	stats: DispatchStats
): Promise<void> {
	const byUser = groupBy(
		rows.filter((row) => !row.read),
		(row) => String(row.recipientId)
	);
	if (byUser.size === 0) {
		return;
	}
	const recipients = await loadRecipients(
		[...byUser.keys()],
		now,
		vapid !== null
	);
	const outgoing: OutgoingPush[] = [];
	const outgoingWeb: OutgoingWebPush[] = [];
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
		const pushes =
			recipient.tokens.length > 0
				? buildUserPushes(allowed, recipient.tokens, recipient.steamId)
				: [];
		const messages =
			recipient.browsers.length > 0
				? buildWebMessages(allowed, {
						showPrivateText: resolvePrefs(recipient.profile?.notificationPrefs)
							.showPrivateText,
						steamId: recipient.steamId,
					})
				: [];
		const wanted = Math.max(pushes.length, messages.length);
		// biome-ignore lint/performance/noAwaitInLoops: one small upsert per recipient
		const budget = await takePushBudget(userId, wanted, now);
		stats.skipped.rateLimited += wanted - budget;
		outgoing.push(...pushes.slice(0, budget));
		for (const message of messages.slice(0, budget)) {
			outgoingWeb.push({ browsers: recipient.browsers, message });
		}
	}
	stats.pushes += outgoing.length;
	const [sent, web] = await Promise.all([
		sendPushes(outgoing, pushClient),
		vapid ? sendWebPushes(outgoingWeb, vapid, webFetch) : null,
	]);
	stats.failedChunks += sent.failedChunks;
	stats.messages += sent.messages;
	stats.pruned += sent.pruned;
	stats.ticketErrors += sent.ticketErrors;
	stats.tickets += sent.tickets;
	stats.webGone += web?.webGone ?? 0;
	stats.webSent += web?.webSent ?? 0;
}

/**
 * Push every committed, not yet dispatched notification that is still
 * unread, batch by batch until none wait. Filters per user: places + category
 * (`notificationPrefs`), quiet hours, registered devices, hourly budget
 * (phones and browsers show the same event, so it counts once). Idempotent per
 * row (claimed before sending). What a stopped run (`signal`, CLAIM_FOR_MS)
 * did not claim waits for the next one.
 */
export async function dispatchPendingPushes(
	{
		batch = DISPATCH_BATCH,
		now = new Date(),
		signal,
		vapid = vapidKeys(),
		webFetch,
	}: {
		batch?: number;
		now?: Date;
		signal?: AbortSignal;
		vapid?: VapidKeys | null;
		webFetch?: WebPushFetch;
	} = {},
	pushClient?: PushClient
): Promise<DispatchStats> {
	const stats = emptyStats();
	if (!isPushEnabled()) {
		return stats;
	}
	const stopAt = Date.now() + CLAIM_FOR_MS;
	stats.expired = await dropExpired(now);
	let more = true;
	while (more && !signal?.aborted && Date.now() < stopAt) {
		// biome-ignore lint/performance/noAwaitInLoops: a batch is claimed only once the one before is sent
		const rows = await claimPending(now, batch);
		stats.claimed += rows.length;
		await sendBatch(rows, { now, pushClient, vapid, webFetch }, stats);
		more = rows.length === batch;
	}
	return stats;
}
