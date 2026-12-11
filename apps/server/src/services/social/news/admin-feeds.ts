// Staff side of news bots (admin+): list, add, change, pause, resume and
// delete feeds. Every change writes one audit line in the same transaction
// (feed-log.ts). A new or changed address is fetched once first and must
// pass; what it holds then is marked seen, so a new feed posts nothing old.
import type { AdminFeed, FeedDraft, FeedsSnapshot } from "@hype/contracts/news";
import {
	describeFeedChanges,
	intervalLabel,
	sameFeedUrl,
} from "@hype/contracts/news-text";
import {
	DELETED,
	mongoose,
	NewsBotModel,
	NewsFeedModel,
	PostModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { StaffActor } from "../../admin/logs";
import { socialNotFound } from "../errors";
import { markSeen } from "./dedupe";
import { logFeedAction, recentFeedLog } from "./feed-log";
import type { CheckedAddress } from "./feed-rules";
import { assertUnique, checkAddress, freeSlug } from "./feed-rules";
import type { FetchDeps } from "./fetch";
import { defaultFetchDeps } from "./fetch";
import { assertStoredPicture, attachPicture } from "./media";
import { nextCheckAt, utcDay } from "./schedule";
import type { BotLean } from "./serialize";
import { toBotSummary } from "./serialize";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

interface FeedLean {
	_id: ObjectIdT;
	botId: ObjectIdT;
	createdAt: Date;
	dailyCap: number;
	day?: string;
	failures?: number;
	intervalMinutes: number;
	lastError?: string | null;
	lastFetchedAt?: Date | null;
	lastNewItemAt?: Date | null;
	nextFetchAt?: Date | null;
	paused?: boolean;
	postsToday?: number;
	skippedToday?: number;
	url: string;
}

const isoOrNull = (d: Date | null | undefined) => (d ? d.toISOString() : null);

function toAdminFeed(
	feed: FeedLean,
	bot: BotLean,
	postCount: number,
	today: string
): AdminFeed {
	const current = feed.day === today;
	return {
		bot: toBotSummary(bot),
		createdAt: feed.createdAt.toISOString(),
		dailyCap: feed.dailyCap,
		failures: feed.failures ?? 0,
		id: String(feed._id),
		intervalMinutes: feed.intervalMinutes,
		lastError: feed.lastError ?? null,
		lastFetchedAt: isoOrNull(feed.lastFetchedAt),
		lastNewItemAt: isoOrNull(feed.lastNewItemAt),
		nextFetchAt: feed.paused ? null : isoOrNull(feed.nextFetchAt),
		paused: Boolean(feed.paused),
		postCount,
		postsToday: current ? (feed.postsToday ?? 0) : 0,
		skippedToday: current ? (feed.skippedToday ?? 0) : 0,
		url: feed.url,
	};
}

/** Visible news posts per bot (one aggregate). */
async function postCounts(botIds: ObjectIdT[]): Promise<Map<string, number>> {
	if (botIds.length === 0) {
		return new Map();
	}
	const rows = await PostModel.aggregate<{ _id: ObjectIdT; n: number }>([
		{
			$match: {
				botId: { $in: botIds },
				deleted: DELETED.visible,
				kind: "news",
			},
		},
		{ $group: { _id: "$botId", n: { $sum: 1 } } },
	]);
	return new Map(rows.map((r) => [String(r._id), r.n]));
}

async function adminFeeds(
	filter: Record<string, unknown>
): Promise<AdminFeed[]> {
	const feeds = await NewsFeedModel.find(filter)
		.sort({ createdAt: -1 })
		.lean<FeedLean[]>();
	const botIds = feeds.map((f) => f.botId);
	const [bots, counts] = await Promise.all([
		NewsBotModel.find({ _id: { $in: botIds } }).lean<BotLean[]>(),
		postCounts(botIds),
	]);
	const botBy = new Map(bots.map((b) => [String(b._id), b]));
	const today = utcDay(new Date());
	return feeds.flatMap((feed) => {
		const bot = botBy.get(String(feed.botId));
		return bot
			? [toAdminFeed(feed, bot, counts.get(String(bot._id)) ?? 0, today)]
			: [];
	});
}

/** GET /api/admin/feeds. */
export async function listFeeds(): Promise<FeedsSnapshot> {
	const [feeds, log] = await Promise.all([adminFeeds({}), recentFeedLog()]);
	return { feeds, log };
}

async function oneFeed(id: ObjectIdT): Promise<AdminFeed> {
	const [feed] = await adminFeeds({ _id: id });
	if (!feed) {
		throw socialNotFound("News feed not found");
	}
	return feed;
}

/**
 * Marks what the address holds now as seen and stores its cache headers:
 * the first scheduled check after this posts only items that are new.
 */
async function prime(
	feedId: ObjectIdT,
	botId: ObjectIdT,
	checked: CheckedAddress,
	intervalMinutes: number,
	session: Session
) {
	const now = new Date();
	await markSeen(botId, checked.feed.items, session);
	await NewsFeedModel.updateOne(
		{ _id: feedId },
		{
			$set: {
				etag: checked.etag,
				failures: 0,
				lastError: null,
				lastFetchedAt: now,
				lastModified: checked.lastModified,
				lastSuccessAt: now,
				nextFetchAt: nextCheckAt({ failures: 0, intervalMinutes, now }),
				primedAt: now,
				url: checked.url,
			},
			$unset: { leaseUntil: 1 },
		},
		{ session }
	);
	await NewsBotModel.updateOne(
		{ _id: botId },
		{
			$set: {
				...(checked.feed.about ? { about: checked.feed.about } : {}),
				...(checked.feed.siteUrl ? { siteUrl: checked.feed.siteUrl } : {}),
			},
		},
		{ session }
	);
}

export interface AdminOptions {
	/** Tests only: a local feed server. */
	deps?: FetchDeps;
}

/** POST /api/admin/feeds: checks the address, then adds the bot and its feed. */
export async function createFeed(
	actor: StaffActor,
	draft: FeedDraft,
	opts: AdminOptions = {}
): Promise<AdminFeed> {
	const name = draft.name.trim();
	await assertStoredPicture(draft.picture);
	await assertUnique({ name, url: draft.url });
	const checked = await checkAddress(draft.url, opts.deps ?? defaultFetchDeps);
	await assertUnique({ name, url: checked.url });
	const slug = await freeSlug(name);
	const feedId = await withTransaction(async (session) => {
		const [bot] = await NewsBotModel.create(
			[{ name, picture: draft.picture, slug }],
			{
				session,
			}
		);
		if (!bot) {
			throw new Error("News bot not created");
		}
		const [feed] = await NewsFeedModel.create(
			[
				{
					botId: bot._id,
					dailyCap: draft.dailyCap,
					intervalMinutes: draft.intervalMinutes,
					url: checked.url,
				},
			],
			{ session }
		);
		if (!feed) {
			throw new Error("News feed not created");
		}
		await attachPicture(bot._id, draft.picture, null, session);
		await prime(feed._id, bot._id, checked, draft.intervalMinutes, session);
		await logFeedAction(
			actor,
			{
				action: "create",
				botId: bot._id,
				detail: `${checked.url}. ${intervalLabel(draft.intervalMinutes)}, at most ${draft.dailyCap} posts a day.`,
				feedName: name,
			},
			session
		);
		return feed._id;
	});
	return oneFeed(feedId);
}

async function loadForChange(id: string) {
	const feed = await NewsFeedModel.findById(new ObjectId(id)).lean<FeedLean>();
	const bot = feed
		? await NewsBotModel.findById(feed.botId).lean<BotLean>()
		: null;
	if (!(feed && bot)) {
		throw socialNotFound("News feed not found");
	}
	return { bot, feed };
}

/** PATCH /api/admin/feeds/:id with a full draft. */
export async function updateFeed(
	actor: StaffActor,
	id: string,
	draft: FeedDraft,
	opts: AdminOptions = {}
): Promise<AdminFeed> {
	const { bot, feed } = await loadForChange(id);
	const before = {
		dailyCap: feed.dailyCap,
		intervalMinutes: feed.intervalMinutes,
		name: bot.name,
		picture: bot.picture ?? null,
		url: feed.url,
	};
	const name = draft.name.trim();
	await assertStoredPicture(draft.picture);
	await assertUnique({ name, url: draft.url }, feed._id);
	const detail = describeFeedChanges(before, { ...draft, name });
	const moved = !sameFeedUrl(feed.url, draft.url);
	const checked = moved
		? await checkAddress(draft.url, opts.deps ?? defaultFetchDeps)
		: null;
	if (checked) {
		await assertUnique({ name, url: checked.url }, feed._id);
	}
	await withTransaction(async (session) => {
		const schedule =
			draft.intervalMinutes !== feed.intervalMinutes && !feed.failures
				? {
						nextFetchAt: nextCheckAt({
							failures: 0,
							intervalMinutes: draft.intervalMinutes,
							now: feed.lastFetchedAt ?? new Date(),
						}),
					}
				: {};
		await NewsFeedModel.updateOne(
			{ _id: feed._id },
			{
				$set: {
					dailyCap: draft.dailyCap,
					intervalMinutes: draft.intervalMinutes,
					...schedule,
				},
			},
			{ session }
		);
		await NewsBotModel.updateOne(
			{ _id: bot._id },
			{ $set: { name, picture: draft.picture } },
			{ session }
		);
		await attachPicture(bot._id, draft.picture, bot.picture ?? null, session);
		if (checked) {
			await prime(feed._id, bot._id, checked, draft.intervalMinutes, session);
		}
		await logFeedAction(
			actor,
			{
				action: "update",
				botId: bot._id,
				detail: detail || "Saved with no changes.",
				feedName: name,
			},
			session
		);
	});
	return oneFeed(feed._id);
}

/** PATCH /api/admin/feeds/:id { paused }. Resuming makes a check due now. */
export async function setFeedPaused(
	actor: StaffActor,
	id: string,
	paused: boolean
): Promise<AdminFeed> {
	const { bot, feed } = await loadForChange(id);
	if (Boolean(feed.paused) !== paused) {
		await withTransaction(async (session) => {
			await NewsFeedModel.updateOne(
				{ _id: feed._id },
				paused
					? { $set: { paused: true } }
					: { $set: { nextFetchAt: new Date(), paused: false } },
				{ session }
			);
			await logFeedAction(
				actor,
				{
					action: paused ? "pause" : "resume",
					botId: bot._id,
					detail: "",
					feedName: bot.name,
				},
				session
			);
		});
	}
	return oneFeed(feed._id);
}

/**
 * DELETE /api/admin/feeds/:id { removePosts }. The bot stays ("ended") with
 * its profile; its posts stay too unless staff remove them (hidden as a
 * staff removal, with their replies).
 */
export async function deleteFeed(
	actor: StaffActor,
	id: string,
	removePosts: boolean
): Promise<{ deleted: true; removedPosts: number }> {
	const { bot, feed } = await loadForChange(id);
	const removedPosts = await withTransaction(async (session) => {
		await NewsFeedModel.deleteOne({ _id: feed._id }, { session });
		await NewsBotModel.updateOne(
			{ _id: bot._id },
			{ $set: { endedAt: new Date() } },
			{ session }
		);
		let removed = 0;
		let kept = 0;
		if (removePosts) {
			const res = await PostModel.updateMany(
				{ botId: bot._id, deleted: DELETED.visible, kind: "news" },
				{
					$set: {
						deleted: DELETED.admin,
						deletedById: new ObjectId(String(actor.id)),
					},
				},
				{ session }
			);
			removed = res.modifiedCount;
		} else {
			kept = await PostModel.countDocuments(
				{ botId: bot._id, deleted: DELETED.visible, kind: "news" },
				{ session }
			);
		}
		await logFeedAction(
			actor,
			{
				action: "delete",
				botId: bot._id,
				detail: removePosts
					? `Deleted with its ${removed} posts.`
					: `Deleted. Its ${kept} posts stay.`,
				feedName: bot.name,
			},
			session
		);
		return removed;
	});
	return { deleted: true, removedPosts };
}
