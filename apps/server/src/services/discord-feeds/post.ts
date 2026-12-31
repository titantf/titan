// Posting to Discord, at once and once. A post is written down first (unique
// per feed and key), then sent. When Discord says "later" (rate limit,
// outage) it is queued and the retry job sends it. When the connection drops
// after the request left, nobody knows if it was posted, so it is never sent
// again: a missed post is better than a double one. A feed posts as the
// titan.tf bot when it has a channel, else through its webhook (webhooks.ts);
// both go through the same steps. When Discord refuses the bot in the channel,
// the post goes through the feed's webhook instead. When that is refused too,
// or there is no webhook, the post waits in the queue until it is out of date,
// so it still goes out once the rights or the webhook are repaired (#1583).
// What marks a thing as told is saved together with its post (`claim`), and the
// post starts out queued: a restart right after that delays it by a minute.
import { type DiscordFeed, DiscordFeedPostModel, mongoose } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";
import { trackPost } from "../../lib/discord-work";
import { incCounter } from "../../lib/metrics";
import { logEvent } from "../../lib/request-log";
import { botRequest, crosspost, type FetchLike } from "./bot";
import { type FeedTarget, feedTarget, feedWebhook } from "./webhooks";

const MINUTE_MS = 60_000;
const TIMEOUT_MS = 10_000;
/** A post that could not be delivered this long after it was made is dropped. */
const STALE_AFTER_MS = 24 * 60 * MINUTE_MS;
const MAX_WAIT_MS = 15 * MINUTE_MS;
/** A row in "sending" this long was cut off by a restart. */
const CUT_OFF_AFTER_MS = 5 * MINUTE_MS;
/** Posts one retry run sends (Discord takes about 30 a minute per webhook). */
const RETRY_BATCH = 25;
/**
 * May not post there: the bot's token or rights, the channel or the webhook is
 * wrong. Nothing was posted, and staff can repair it.
 */
export const REFUSED = [401, 403, 404];
/** Feeds that are not published to the servers following an announcement channel. */
const NOT_PUBLISHED = new Set<DiscordFeed>(["casino", "challenges"]);

export interface PostDeps {
	/** The webhook used when Discord refuses the bot; default: the feed's. */
	fallback?: string | null;
	fetchImpl?: FetchLike;
	now?: Date;
	/** Where the feed posts; default: the server's settings. */
	target?: FeedTarget | null;
	/** Shorthand for a webhook target (null: the feed is off). */
	webhook?: string | null;
	/** Webhooks that are not in the environment, by feed (seeds). */
	webhooks?: Partial<Record<DiscordFeed, string>>;
}

/** The feed's target: the one given, else the server's settings. */
export function targetOf(feed: DiscordFeed, deps: PostDeps): FeedTarget | null {
	if (deps.target !== undefined) {
		return deps.target;
	}
	if (deps.webhook !== undefined) {
		return deps.webhook ? { kind: "webhook", url: deps.webhook } : null;
	}
	const url = deps.webhooks?.[feed];
	return feedTarget(feed) ?? (url ? { kind: "webhook", url } : null);
}

/** The webhook to use when Discord refuses the bot, if there is one. */
function fallbackOf(feed: DiscordFeed, deps: PostDeps): string | null {
	if (deps.fallback !== undefined) {
		return deps.fallback;
	}
	const fromSettings = deps.target === undefined && deps.webhook === undefined;
	return fromSettings ? (deps.webhooks?.[feed] ?? feedWebhook(feed)) : null;
}

/** Notes in `session` that a thing is told; false when it was before. */
export type PostClaim = (session: mongoose.ClientSession) => Promise<boolean>;

export interface PostOptions {
	/**
	 * Saved in one transaction with the post, so there is never one without the
	 * other. False or a duplicate key: told before, nothing is posted. Also runs
	 * when the feed is off, so switching it on later brings up nothing old.
	 */
	claim?: PostClaim;
	/** Too late to post after this moment. Default: a day from now. */
	staleAt?: Date;
}

/**
 * off: the feed has no channel and no webhook. duplicate: this was posted
 * before. sent: it is in the channel. queued: the retry job will send it.
 * failed / unknown: see DISCORD_FEED_POST_STATES.
 */
export type PostResult =
	| "duplicate"
	| "failed"
	| "off"
	| "queued"
	| "sent"
	| "unknown";

type Outcome =
	| { kind: "failed" | "unknown"; status?: number }
	| { kind: "queued"; status?: number; waitMs?: number }
	| { kind: "sent"; messageId?: string };

/** The connection was never made, so nothing was posted. */
const NEVER_SENT = new Set([
	"ConnectionRefused",
	"EAI_AGAIN",
	"ECONNREFUSED",
	"ENETUNREACH",
	"ENOTFOUND",
	"FailedToOpenSocket",
]);

async function waitOf(res: Response): Promise<number | undefined> {
	const body = (await res.json().catch(() => null)) as {
		retry_after?: unknown;
	} | null;
	const seconds = Number(body?.retry_after ?? res.headers.get("retry-after"));
	return Number.isFinite(seconds) && seconds > 0
		? Math.ceil(seconds * 1000)
		: undefined;
}

/** The request that posts `body` to `target`. */
function requestOf(
	target: FeedTarget,
	body: unknown
): { init: RequestInit; url: string } {
	if (target.kind === "bot") {
		return botRequest(target.channelId, target.token, body);
	}
	return {
		init: {
			body: JSON.stringify(body),
			headers: { "content-type": "application/json" },
			method: "POST",
			signal: AbortSignal.timeout(TIMEOUT_MS),
		},
		// `wait` makes Discord answer with the message it made.
		url: `${target.url}?wait=true`,
	};
}

/** One request to Discord. Never throws. */
async function send(
	target: FeedTarget,
	body: unknown,
	fetchImpl: FetchLike
): Promise<Outcome> {
	let res: Response;
	try {
		const { init, url } = requestOf(target, body);
		res = await fetchImpl(url, init);
	} catch (error) {
		const { code } = error as { code?: string };
		return { kind: code && NEVER_SENT.has(code) ? "queued" : "unknown" };
	}
	const { status } = res;
	if (res.ok) {
		const message = (await res.json().catch(() => null)) as {
			id?: string;
		} | null;
		return { kind: "sent", messageId: message?.id };
	}
	if (status === 429) {
		return { kind: "queued", status, waitMs: await waitOf(res) };
	}
	// 504: the gateway gave up waiting, the post may still have been made.
	if (status === 504) {
		return { kind: "unknown", status };
	}
	return { kind: status >= 500 ? "queued" : "failed", status };
}

interface PostRow {
	_id: mongoose.Types.ObjectId;
	attempts: number;
	body?: unknown;
	feed: DiscordFeed;
	staleAt: Date;
}

/** A post nobody may make yet waits like one Discord could not take. */
const waitWhenRefused = (outcome: Outcome): Outcome =>
	outcome.kind === "failed" && REFUSED.includes(outcome.status ?? 0)
		? { kind: "queued", status: outcome.status }
		: outcome;

/** Sends to the feed's target; a refused bot post goes through the webhook. */
async function sendRow(
	row: PostRow,
	target: FeedTarget,
	deps: PostDeps
): Promise<{ outcome: Outcome; via: FeedTarget }> {
	const { fetchImpl = fetch } = deps;
	const outcome = await send(target, row.body, fetchImpl);
	const status = outcome.kind === "failed" ? (outcome.status ?? 0) : 0;
	const refused = target.kind === "bot" && REFUSED.includes(status);
	const url = refused ? fallbackOf(row.feed, deps) : null;
	if (!url) {
		return { outcome: waitWhenRefused(outcome), via: target };
	}
	logEvent("warn", {
		action: "discord-feed.bot-refused",
		feed: { name: row.feed, status },
	});
	const via: FeedTarget = { kind: "webhook", url };
	const second = await send(via, row.body, fetchImpl);
	return { outcome: waitWhenRefused(second), via };
}

/** Sends a claimed row and writes down what became of it. */
async function deliver(
	row: PostRow,
	target: FeedTarget,
	deps: PostDeps
): Promise<PostResult> {
	const { fetchImpl = fetch, now } = deps;
	const { outcome, via } = await sendRow(row, target, deps);
	const at = now ?? new Date();
	if (outcome.kind === "sent") {
		await DiscordFeedPostModel.updateOne(
			{ _id: row._id },
			{
				$set: {
					messageId: outcome.messageId,
					sentAt: at,
					state: "sent",
					updatedAt: at,
				},
				$unset: { body: 1, nextAttemptAt: 1 },
			}
		);
		// Written down as sent first: a failed publish never posts it again.
		if (
			via.kind === "bot" &&
			outcome.messageId &&
			!NOT_PUBLISHED.has(row.feed)
		) {
			await crosspost(via.channelId, via.token, outcome.messageId, fetchImpl);
		}
		return "sent";
	}
	const backoffMs = Math.min(2 ** (row.attempts - 1) * MINUTE_MS, MAX_WAIT_MS);
	const waitMs = outcome.kind === "queued" ? outcome.waitMs : undefined;
	const nextAttemptAt = new Date(at.getTime() + (waitMs ?? backoffMs));
	const state: PostResult =
		outcome.kind === "queued" && nextAttemptAt >= row.staleAt
			? "failed"
			: outcome.kind;
	await DiscordFeedPostModel.updateOne(
		{ _id: row._id },
		{
			$set: {
				lastStatus: outcome.status,
				state,
				updatedAt: at,
				...(state === "queued" ? { nextAttemptAt } : {}),
			},
			...(state === "queued" ? {} : { $unset: { body: 1, nextAttemptAt: 1 } }),
		}
	);
	incCounter("hype_webhook_failures_total", {
		target: `discord-feed.${row.feed}`,
	});
	logEvent("warn", {
		action: "discord-feed.not-sent",
		feed: {
			name: row.feed,
			state,
			status: outcome.status ?? null,
			via: via.kind,
		},
	});
	return state;
}

/** Saves a claim and its post together. False when it was told before. */
async function writeClaimed(
	claim: PostClaim,
	post: Record<string, unknown> | null
): Promise<boolean> {
	try {
		return await withTransaction(async (session) => {
			if (!(await claim(session))) {
				return false;
			}
			if (post) {
				await DiscordFeedPostModel.create([post], { session });
			}
			return true;
		});
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return false;
		}
		throw error;
	}
}

/** Sends a post saved with its claim. On an error the retry job has it. */
async function sendWritten(
	row: PostRow,
	target: FeedTarget,
	deps: PostDeps
): Promise<PostResult> {
	let taken = false;
	try {
		const { modifiedCount } = await DiscordFeedPostModel.updateOne(
			{ _id: row._id, attempts: 0, state: "queued" },
			{
				$inc: { attempts: 1 },
				$set: { state: "sending", updatedAt: deps.now ?? new Date() },
			}
		);
		taken = modifiedCount > 0;
		return taken ? await deliver(row, target, deps) : "queued";
	} catch (error) {
		logEvent(
			"error",
			{ action: "discord-feed.error", feed: { name: row.feed } },
			error
		);
		return taken ? "unknown" : "queued";
	}
}

async function postOnce(
	feed: DiscordFeed,
	key: string,
	body: Record<string, unknown>,
	options: PostOptions,
	deps: PostDeps
): Promise<PostResult> {
	const target = targetOf(feed, deps);
	const { claim } = options;
	if (!(target || claim)) {
		return "off";
	}
	const now = deps.now ?? new Date();
	const row = {
		_id: new mongoose.Types.ObjectId(),
		attempts: 1,
		body,
		feed,
		staleAt: options.staleAt ?? new Date(now.getTime() + STALE_AFTER_MS),
	};
	if (claim) {
		const post = {
			...row,
			attempts: 0,
			createdAt: now,
			key,
			nextAttemptAt: new Date(now.getTime() + MINUTE_MS),
			state: "queued",
			updatedAt: now,
		};
		if (!(await writeClaimed(claim, target ? post : null))) {
			return "duplicate";
		}
	}
	if (!target) {
		return "off";
	}
	if (claim) {
		return await sendWritten(row, target, deps);
	}
	try {
		await DiscordFeedPostModel.create({
			...row,
			createdAt: now,
			key,
			state: "sending",
			updatedAt: now,
		});
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return "duplicate";
		}
		throw error;
	}
	return await deliver(row, target, deps);
}

/**
 * Posts `body` (card.ts) to a feed, once per `key`. Call it after the
 * transaction that made the thing committed. A shutdown waits for it, also
 * when the caller does not.
 */
export function postToFeed(
	feed: DiscordFeed,
	key: string,
	body: Record<string, unknown>,
	options: PostOptions = {},
	deps: PostDeps = {}
): Promise<PostResult> {
	return trackPost(postOnce(feed, key, body, options, deps));
}

/** `postToFeed` for a request that must not wait for, or fail with, Discord. */
export function postInBackground(
	feed: DiscordFeed,
	key: string,
	body: Record<string, unknown>,
	options?: PostOptions
): void {
	postToFeed(feed, key, body, options).catch((error: unknown) => {
		logEvent(
			"error",
			{ action: "discord-feed.error", feed: { name: feed } },
			error
		);
	});
}

export interface RetrySummary {
	cutOff: number;
	failed: number;
	queued: number;
	/** Feeds with posts waiting because Discord refuses them. */
	refused: DiscordFeed[];
	sent: number;
}

/** The retry job: sends what is due, oldest first. */
export async function retryPosts(
	deps: PostDeps & { signal?: AbortSignal } = {}
): Promise<RetrySummary> {
	const now = deps.now ?? new Date();
	const cutOff = await DiscordFeedPostModel.updateMany(
		{
			state: "sending",
			updatedAt: { $lt: new Date(now.getTime() - CUT_OFF_AFTER_MS) },
		},
		{ $set: { state: "unknown", updatedAt: now }, $unset: { body: 1 } }
	);
	const summary: RetrySummary = {
		cutOff: cutOff.modifiedCount,
		failed: 0,
		queued: 0,
		refused: [],
		sent: 0,
	};
	for (let i = 0; i < RETRY_BATCH && !deps.signal?.aborted; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: posts keep their order and Discord's pace
		const row = await DiscordFeedPostModel.findOneAndUpdate(
			{ nextAttemptAt: { $lte: now }, state: "queued" },
			{ $inc: { attempts: 1 }, $set: { state: "sending", updatedAt: now } },
			{ returnDocument: "after", sort: { nextAttemptAt: 1 } }
		).lean<PostRow>();
		if (!row) {
			break;
		}
		const target = targetOf(row.feed, deps);
		if (!target || row.staleAt <= now) {
			await DiscordFeedPostModel.updateOne(
				{ _id: row._id },
				{ $set: { state: "failed" }, $unset: { body: 1, nextAttemptAt: 1 } }
			);
			summary.failed += 1;
			logEvent("warn", {
				action: "discord-feed.dropped",
				feed: { name: row.feed, reason: target ? "too-late" : "off" },
			});
			continue;
		}
		const result = await deliver(row, target, deps);
		if (result === "sent" || result === "queued") {
			summary[result] += 1;
		} else {
			summary.failed += 1;
		}
	}
	summary.refused = await DiscordFeedPostModel.distinct("feed", {
		lastStatus: { $in: REFUSED },
		state: "queued",
	});
	return summary;
}
