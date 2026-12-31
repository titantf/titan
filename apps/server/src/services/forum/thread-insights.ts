// Thread insights, the reading side (#1213): the post insights card (#790)
// for a forum thread. Views and Viewers come from ForumThreadInsight rows
// (./thread-views.ts); Reach from ForumView (signed-in players who ever
// opened it, back to the old site); Replies, Reactions and Follows (thread
// subscriptions) from their own rows. Each stands against the author's
// typical thread at the same age, and views and engagement have a line over
// time. Only the thread's author and staff (mods and up) may read them.

import type {
	ThreadInsights,
	ThreadInsightsQuery,
} from "@hype/contracts/forum-insights";
import type {
	InsightMetric,
	InsightRange,
} from "@hype/contracts/social-insights";
import {
	FORUM_DELETED,
	FollowModel,
	ForumCommentModel,
	ForumReactionModel,
	ForumSubscriptionModel,
	ForumThreadInsightModel,
	ForumThreadModel,
	ForumViewModel,
} from "@hype/db";
import {
	compareToTypical,
	MIN_TYPICAL,
	median,
	TYPICAL_POSTS,
} from "../social/post-insights";
import { insightsRole } from "../social/viewer";
import { ForumError } from "./errors";
import type { ObjectId } from "./mongo";
import { goneComments } from "./reply-count";
import { findThread, type Viewer } from "./shared";

const HOUR_MS = 3_600_000;
/** Points of a line over time (about). */
const MAX_POINTS = 48;
const RANGE_HOURS: Record<Exclude<InsightRange, "since">, number> = {
	day: 24,
	week: 168,
};

const KINDS = ["view", "reach", "reply", "reaction", "follow"] as const;
type Kind = (typeof KINDS)[number];
/** Kinds counted from their own rows, one per player (not view rows). */
const USER_KINDS = ["reach", "reply", "reaction", "follow"] as const;
/** What the Engagement line adds up. */
const ENGAGEMENT: readonly Kind[] = ["reply", "reaction", "follow"];

/** Rows of one kind: per thread, the count at each hour of age. */
type Hours = Map<string, Map<number, number>>;
type Counts = Record<Kind, Hours>;

const ageHours = (from: Date, at: Date) =>
	Math.max(0, Math.floor((at.getTime() - from.getTime()) / HOUR_MS));

function add(hours: Hours, thread: string, hour: number, n = 1) {
	let byHour = hours.get(thread);
	if (!byHour) {
		byHour = new Map();
		hours.set(thread, byHour);
	}
	byHour.set(hour, (byHour.get(hour) ?? 0) + n);
}

/** Rows of `kind` of one thread up to `maxAge` hours (all when undefined). */
function total(
	counts: Counts,
	kinds: readonly Kind[],
	id: string,
	maxAge?: number
) {
	let sum = 0;
	for (const kind of kinds) {
		for (const [hour, n] of counts[kind].get(id) ?? []) {
			if (maxAge === undefined || hour <= maxAge) {
				sum += n;
			}
		}
	}
	return sum;
}

interface ThreadLite {
	_id: ObjectId;
	createdAt: Date;
}

/** The author's threads before this one, newest first. */
const earlierThreads = (authorId: ObjectId, before: Date) =>
	ForumThreadModel.find(
		{ authorId, createdAt: { $lt: before }, deleted: FORUM_DELETED.none },
		"_id createdAt"
	)
		.sort("-createdAt")
		.limit(TYPICAL_POSTS)
		.lean<ThreadLite[]>();

/** One reply, reaction, subscription or first view, by its player. */
interface UserRow {
	createdAt?: Date | null;
	threadId: ObjectId;
	userId: ObjectId;
}

const USER_FIELDS = "createdAt threadId userId";

/** Replies, reactions, subscriptions and first views of these threads by others. */
async function userRows(
	ids: ObjectId[],
	authorId: ObjectId
): Promise<Record<Exclude<Kind, "view">, UserRow[]>> {
	const byOthers = { threadId: { $in: ids }, userId: { $ne: authorId } };
	// Replies under a deleted comment do not show (./reply-count.ts).
	const gone = await goneComments({ $in: ids });
	const [replies, reaction, follow, reach] = await Promise.all([
		ForumCommentModel.find(
			{
				authorId: { $ne: authorId },
				deleted: FORUM_DELETED.none,
				parentId: { $nin: gone },
				threadId: { $in: ids },
			},
			"authorId createdAt threadId"
		).lean<(Omit<UserRow, "userId"> & { authorId: ObjectId })[]>(),
		ForumReactionModel.find(byOthers, USER_FIELDS).lean<UserRow[]>(),
		ForumSubscriptionModel.find(byOthers, USER_FIELDS).lean<UserRow[]>(),
		ForumViewModel.find(byOthers, USER_FIELDS).lean<UserRow[]>(),
	]);
	const reply = replies.map(({ authorId: userId, ...r }) => ({ ...r, userId }));
	return { follow, reach, reaction, reply };
}

/** Of `users`, the ones who follow the author now (the audience filter). */
async function followersAmong(authorId: ObjectId, users: ObjectId[]) {
	if (users.length === 0) {
		return new Set<string>();
	}
	const rows = await FollowModel.find(
		{ followeeId: authorId, followerId: { $in: users } },
		"followerId"
	).lean<{ followerId: ObjectId }[]>();
	return new Set(rows.map((r) => String(r.followerId)));
}

const viewMatch = (
	ids: ObjectId[],
	audience: ThreadInsightsQuery["audience"],
	maxAge: number
) => ({
	ageH: { $lte: maxAge },
	threadId: { $in: ids },
	...(audience === "followers" ? { follower: true } : {}),
	...(audience === "others" ? { follower: { $ne: true } } : {}),
});

/** View rows per thread and hour, up to `maxAge` hours. */
const viewHours = (
	ids: ObjectId[],
	audience: ThreadInsightsQuery["audience"],
	maxAge: number
) =>
	ForumThreadInsightModel.aggregate<{
		_id: { h: number; t: ObjectId };
		n: number;
	}>([
		{ $match: viewMatch(ids, audience, maxAge) },
		{ $group: { _id: { h: "$ageH", t: "$threadId" }, n: { $sum: 1 } } },
	]);

/** Distinct readers per thread, up to `maxAge` hours. */
const viewerCounts = async (
	ids: ObjectId[],
	audience: ThreadInsightsQuery["audience"],
	maxAge: number
) => {
	if (ids.length === 0) {
		return new Map<string, number>();
	}
	const rows = await ForumThreadInsightModel.aggregate<{
		_id: ObjectId;
		n: number;
	}>([
		{ $match: viewMatch(ids, audience, maxAge) },
		{ $group: { _id: { t: "$threadId", v: "$viewer" } } },
		{ $group: { _id: "$_id.t", n: { $sum: 1 } } },
	]);
	return new Map(rows.map((r) => [String(r._id), r.n]));
};

/** Every kind's rows, bucketed by hour of each thread's age. */
async function countsOf(
	threads: ThreadLite[],
	authorId: ObjectId,
	audience: ThreadInsightsQuery["audience"],
	maxAge: number
): Promise<Counts> {
	const ids = threads.map((t) => t._id);
	const born = new Map(threads.map((t) => [String(t._id), t.createdAt]));
	const [views, rows] = await Promise.all([
		viewHours(ids, audience, maxAge),
		userRows(ids, authorId),
	]);
	const counts = Object.fromEntries(KINDS.map((k) => [k, new Map()])) as Counts;
	for (const v of views) {
		add(counts.view, String(v._id.t), v._id.h, v.n);
	}
	const all = Object.values(rows).flat();
	const followers =
		audience === "all"
			? null
			: await followersAmong(authorId, [
					...new Map(all.map((r) => [String(r.userId), r.userId])).values(),
				]);
	const wanted = (user: ObjectId) =>
		followers === null ||
		followers.has(String(user)) === (audience === "followers");
	for (const kind of USER_KINDS) {
		for (const row of rows[kind]) {
			const thread = String(row.threadId);
			const createdAt = born.get(thread);
			if (createdAt && wanted(row.userId)) {
				const at = new Date(row.createdAt ?? createdAt);
				add(counts[kind], thread, ageHours(createdAt, at));
			}
		}
	}
	return counts;
}

/** The points of a line over time: 0, then every `bucket` hours to the span. */
function pointsOf(span: number) {
	const bucket = Math.max(1, Math.ceil(span / MAX_POINTS));
	const points = [0];
	for (let h = bucket; h < span + bucket; h += bucket) {
		points.push(h);
	}
	return { bucket, points };
}

/** Rows so far at each point: a row of hour h is in by the end of it (h < point). */
function cumulative(
	counts: Counts,
	kinds: readonly Kind[],
	id: string,
	points: number[]
) {
	return points.map((point) => total(counts, kinds, id, point - 1));
}

function lineOf(
	counts: Counts,
	kinds: readonly Kind[],
	thread: ThreadLite,
	earlier: ThreadLite[],
	opts: { age: number; bucket: number; now: Date; points: number[] }
): ThreadInsights["series"] {
	const id = String(thread._id);
	const own = cumulative(counts, kinds, id, opts.points);
	const others = earlier.map((t) => ({
		age: ageHours(t.createdAt, opts.now),
		values: cumulative(counts, kinds, String(t._id), opts.points),
	}));
	return opts.points.map((hour, i) => {
		// Only earlier threads that had reached this age count toward it.
		const old = others
			.filter((o) => o.age >= hour)
			.map((o) => o.values[i] ?? 0);
		return {
			hour,
			post: hour - opts.bucket > opts.age ? null : (own[i] ?? 0),
			typical: old.length >= MIN_TYPICAL ? median(old) : null,
		};
	});
}

/** GET /threads/:id/insights. */
export async function threadInsights(
	param: string,
	viewer: Viewer | null,
	query: ThreadInsightsQuery,
	now = new Date()
): Promise<ThreadInsights> {
	const thread = await findThread(param);
	if (!insightsRole(thread.authorId, viewer)) {
		throw new ForumError(
			403,
			"FORBIDDEN",
			"Only the author and staff can see this thread's insights."
		);
	}
	const authorId = thread.authorId as ObjectId;
	const self: ThreadLite = {
		_id: thread._id,
		createdAt: new Date(thread.createdAt ?? now),
	};
	const age = ageHours(self.createdAt, now);
	const span =
		query.range === "since" ? Math.max(1, age + 1) : RANGE_HOURS[query.range];
	const earlier = await earlierThreads(authorId, self.createdAt);
	const all = [self, ...earlier];
	// Earlier threads are measured at this thread's age, or the chart's span.
	const maxAge = Math.max(age, span);
	const [counts, viewers, sameAgeViewers] = await Promise.all([
		countsOf(all, authorId, query.audience, maxAge),
		viewerCounts([self._id], query.audience, maxAge),
		viewerCounts(
			earlier.map((t) => t._id),
			query.audience,
			age
		),
	]);
	const enough = earlier.length >= MIN_TYPICAL;
	const metric = (
		value: number,
		atSameAge: (t: ThreadLite) => number
	): InsightMetric => {
		const typical = enough ? median(earlier.map(atSameAge)) : null;
		return { compare: compareToTypical(value, typical), typical, value };
	};
	const kind = (k: Kind) =>
		metric(total(counts, [k], String(self._id)), (t) =>
			total(counts, [k], String(t._id), age)
		);
	const { bucket, points } = pointsOf(span);
	const line = { age, bucket, now, points };
	return {
		audience: query.audience,
		bucketHours: bucket,
		engagement: lineOf(counts, ENGAGEMENT, self, earlier, line),
		metrics: {
			follows: kind("follow"),
			reach: kind("reach"),
			reactions: kind("reaction"),
			replies: kind("reply"),
			viewers: metric(
				viewers.get(String(self._id)) ?? 0,
				(t) => sameAgeViewers.get(String(t._id)) ?? 0
			),
			views: kind("view"),
		},
		postedAt: self.createdAt.toISOString(),
		range: query.range,
		series: lineOf(counts, ["view"], self, earlier, line),
		typicalOf: enough ? earlier.length : 0,
	};
}
