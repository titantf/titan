// Post insights, the author's side (#790): Views, Viewers, Profile visits and
// Follows of one post against the author's typical post, views over time,
// and the activity list (who liked it). The author and staff (mods and up)
// read the numbers (#1528); who did what is the author's alone. A reply
// (#1416) has them too.
// The counting side is ./post-views.ts.

import type {
	InsightAudience,
	InsightMetric,
	InsightRange,
	PostActivityQuery,
	PostInsights,
	PostInsightsQuery,
} from "@hype/contracts/social-insights";
import {
	DELETED,
	FollowModel,
	mongoose,
	PostInsightModel,
	PostLikeModel,
	PostModel,
	ReplyModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
} from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { loadAuthors, unknownAuthor } from "./authors";
import { socialForbidden } from "./errors";
import { isObjectIdString } from "./ids";
import { getVisiblePost } from "./posts";
import { insightsRole, type Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

const HOUR_MS = 3_600_000;
/** Earlier posts "Your typical post" is made of. */
export const TYPICAL_POSTS = 20;
/** Fewer earlier posts than this: no comparison at all. */
export const MIN_TYPICAL = 3;
/** Points of "Views over time" (about). */
const MAX_POINTS = 48;
const RANGE_HOURS: Record<Exclude<InsightRange, "since">, number> = {
	day: 24,
	week: 168,
};

type Author = Pick<Viewer, "id" | "role">;

/** The post or reply; 404 when `viewer` can't read the post it is under. */
async function readablePost(postId: string, viewer: Author | null) {
	const reply = isObjectIdString(postId)
		? await ReplyModel.findOne({
				_id: postId,
				deleted: DELETED.visible,
			}).lean()
		: null;
	if (!reply) {
		return getVisiblePost(postId, viewer);
	}
	await getVisiblePost(String(reply.postId), viewer);
	return reply;
}

/** The post, when `viewer` may read its numbers; 403 for anyone else. */
async function postWithInsights(postId: string, viewer: Author | null) {
	const post = await readablePost(postId, viewer);
	if (!insightsRole(post.authorId, viewer)) {
		throw socialForbidden(
			"Only the author and staff can see this post's insights"
		);
	}
	return post as typeof post & { authorId: ObjectIdT };
}

/** The post, when `viewer` wrote it; 403 for anyone else, staff too. */
async function ownPost(postId: string, viewer: Author | null) {
	const post = await readablePost(postId, viewer);
	if (insightsRole(post.authorId, viewer) !== "author") {
		throw socialForbidden("Only the author can see this post's activity");
	}
	return post as typeof post & { authorId: ObjectIdT };
}

export function median(values: readonly number[]): number | null {
	if (values.length === 0) {
		return null;
	}
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2
		? (sorted[mid] as number)
		: ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** Higher / typical / lower: a 20% band, and at least 2 apart. */
export function compareToTypical(
	value: number,
	typical: number | null
): InsightMetric["compare"] {
	if (typical === null) {
		return null;
	}
	if (value > typical * 1.2 && value - typical >= 2) {
		return "higher";
	}
	if (value < typical * 0.8 && typical - value >= 2) {
		return "lower";
	}
	return "typical";
}

const audienceFilter = (audience: InsightAudience) => {
	if (audience === "followers") {
		return { follower: true };
	}
	return audience === "others" ? { follower: { $ne: true } } : {};
};

interface HourRow {
	_id: { h: number; k: string; p: ObjectIdT };
	n: number;
}

/** Rows per post, kind and hour of age, up to `maxAge` hours. */
const hourRows = (
	postIds: ObjectIdT[],
	audience: InsightAudience,
	maxAge: number
) =>
	PostInsightModel.aggregate<HourRow>([
		{
			$match: {
				ageH: { $lte: maxAge },
				kind: { $in: ["view", "profile", "follow"] },
				postId: { $in: postIds },
				...audienceFilter(audience),
			},
		},
		{
			$group: {
				_id: { h: "$ageH", k: "$kind", p: "$postId" },
				n: { $sum: 1 },
			},
		},
	]);

/** Distinct readers per post, up to `maxAge` hours. */
const viewerCounts = (
	postIds: ObjectIdT[],
	audience: InsightAudience,
	maxAge: number
) =>
	PostInsightModel.aggregate<{ _id: ObjectIdT; n: number }>([
		{
			$match: {
				ageH: { $lte: maxAge },
				kind: "view",
				postId: { $in: postIds },
				...audienceFilter(audience),
			},
		},
		{ $group: { _id: { p: "$postId", v: "$viewer" } } },
		{ $group: { _id: "$_id.p", n: { $sum: 1 } } },
	]);

/**
 * The author's posts before this one, newest first (any audience); for a
 * reply their replies before it.
 */
const earlierPosts = (authorId: ObjectIdT, before: Date, reply: boolean) =>
	(reply ? ReplyModel : PostModel)
		.find(
			{
				authorId,
				createdAt: { $lt: before },
				deleted: DELETED.visible,
				kind: "user",
			},
			"_id createdAt",
			{ ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK }
		)
		.sort("-createdAt")
		.limit(TYPICAL_POSTS)
		.lean<{ _id: ObjectIdT; createdAt: Date }[]>();

const ageHours = (from: Date, now: Date) =>
	Math.max(0, Math.floor((now.getTime() - from.getTime()) / HOUR_MS));

interface Totals {
	follow: number;
	profile: number;
	view: number;
	viewers: number;
}

function totalsOf(rows: HourRow[], viewers: { _id: ObjectIdT; n: number }[]) {
	const totals = new Map<string, Totals>();
	const of = (id: ObjectIdT) => {
		const key = String(id);
		let t = totals.get(key);
		if (!t) {
			t = { follow: 0, profile: 0, view: 0, viewers: 0 };
			totals.set(key, t);
		}
		return t;
	};
	for (const row of rows) {
		const t = of(row._id.p);
		const kind = row._id.k as keyof Totals;
		t[kind] += row.n;
	}
	for (const row of viewers) {
		of(row._id).viewers = row.n;
	}
	return (id: ObjectIdT) => of(id);
}

/** Views so far at each point, for one post's hour rows. */
function cumulative(rows: HourRow[], points: number[]): number[] {
	const sorted = rows
		.filter((r) => r._id.k === "view")
		.sort((a, b) => a._id.h - b._id.h);
	const out: number[] = [];
	let i = 0;
	let sum = 0;
	for (const point of points) {
		// A row of hour h is in by the end of that hour: h < point.
		while (i < sorted.length && (sorted[i] as HourRow)._id.h < point) {
			sum += (sorted[i] as HourRow).n;
			i += 1;
		}
		out.push(sum);
	}
	return out;
}

function seriesOf(
	post: { _id: ObjectIdT },
	earlier: { _id: ObjectIdT; createdAt: Date }[],
	rows: HourRow[],
	opts: { age: number; now: Date; span: number }
) {
	const bucket = Math.max(1, Math.ceil(opts.span / MAX_POINTS));
	const points = [0];
	for (let h = bucket; h < opts.span + bucket; h += bucket) {
		points.push(h);
	}
	const byPost = (id: ObjectIdT) => rows.filter((r) => r._id.p.equals(id));
	const own = cumulative(byPost(post._id), points);
	const others = earlier.map((p) => ({
		age: ageHours(p.createdAt, opts.now),
		values: cumulative(byPost(p._id), points),
	}));
	const series = points.map((hour, i) => {
		// Only earlier posts that had reached this age count toward it.
		const old = others
			.filter((o) => o.age >= hour)
			.map((o) => o.values[i] ?? 0);
		return {
			hour,
			post: hour - bucket > opts.age ? null : (own[i] ?? 0),
			typical: old.length >= MIN_TYPICAL ? median(old) : null,
		};
	});
	return { bucket, series };
}

/** GET /posts/:id/insights. */
export async function postInsights(
	postId: string,
	viewer: Author | null,
	query: PostInsightsQuery,
	now = new Date()
): Promise<PostInsights> {
	const post = await postWithInsights(postId, viewer);
	const age = ageHours(post.createdAt, now);
	const span =
		query.range === "since" ? Math.max(1, age + 1) : RANGE_HOURS[query.range];
	const earlier = await earlierPosts(
		post.authorId,
		post.createdAt,
		Boolean(post.postId)
	);
	const ids = [post._id, ...earlier.map((p) => p._id)];
	// Earlier posts are measured at this post's age, or the chart's span.
	const maxAge = Math.max(age, span);
	const [rows, viewers, sameAgeViewers] = await Promise.all([
		hourRows(ids, query.audience, maxAge),
		viewerCounts([post._id], query.audience, maxAge),
		viewerCounts(
			earlier.map((p) => p._id),
			query.audience,
			age
		),
	]);
	const sameAge = rows.filter((r) => r._id.h <= age);
	const totals = totalsOf(rows, viewers);
	const earlierTotals = totalsOf(sameAge, sameAgeViewers);
	const enough = earlier.length >= MIN_TYPICAL;
	const metric = (key: keyof Totals): InsightMetric => {
		const value = totals(post._id)[key];
		const typical = enough
			? median(earlier.map((p) => earlierTotals(p._id)[key]))
			: null;
		return { compare: compareToTypical(value, typical), typical, value };
	};
	const { bucket, series } = seriesOf(post, earlier, rows, { age, now, span });
	return {
		audience: query.audience,
		bucketHours: bucket,
		metrics: {
			follows: metric("follow"),
			profileVisits: metric("profile"),
			viewers: metric("viewers"),
			views: metric("view"),
		},
		postedAt: post.createdAt.toISOString(),
		range: query.range,
		series,
		typicalOf: enough ? earlier.length : 0,
	};
}

const ACTIVITY_PAGE = 30;

/** GET /posts/:id/activity: the likes, newest or oldest first. */
export async function postActivity(
	postId: string,
	viewer: Author | null,
	query: PostActivityQuery
) {
	const post = await ownPost(postId, viewer);
	const direction = query.sort === "oldest" ? 1 : -1;
	const likes = await PostLikeModel.find({
		postId: post._id,
		...cursorFilter(query.cursor, "createdAt", direction),
	})
		.sort({ createdAt: direction, _id: direction })
		.limit(ACTIVITY_PAGE + 1)
		.select("_id createdAt userId")
		.lean<{ _id: ObjectIdT; createdAt: Date; userId: ObjectIdT }[]>();
	const page = cursorPage(likes, ACTIVITY_PAGE, (l) => ({
		id: l._id,
		v: l.createdAt,
	}));
	const userIds = page.items.map((l) => l.userId);
	const me = new ObjectId((viewer as Author).id);
	const [authors, follows, views] = await Promise.all([
		loadAuthors(userIds),
		// Both ways between the author and these players, for Follow buttons.
		FollowModel.find(
			{
				$or: [
					{ followeeId: { $in: userIds }, followerId: me },
					{ followeeId: me, followerId: { $in: userIds } },
				],
			},
			"followeeId followerId"
		).lean<{ followeeId: ObjectIdT; followerId: ObjectIdT }[]>(),
		PostInsightModel.countDocuments({ kind: "view", postId: post._id }),
	]);
	const followed = new Set(
		follows
			.filter((f) => f.followerId.equals(me))
			.map((f) => String(f.followeeId))
	);
	const followers = new Set(
		follows
			.filter((f) => f.followeeId.equals(me))
			.map((f) => String(f.followerId))
	);
	return {
		items: page.items.map((l) => ({
			at: l.createdAt.toISOString(),
			followedBy: followers.has(String(l.userId)),
			following: followed.has(String(l.userId)),
			id: String(l._id),
			kind: "like" as const,
			user: authors.get(String(l.userId)) ?? unknownAuthor(String(l.userId)),
		})),
		likes: post.likeCount ?? 0,
		nextCursor: page.nextCursor ?? null,
		views,
	};
}
