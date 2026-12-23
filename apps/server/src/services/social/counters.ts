// Feed counters: rebuild the denormalised post and comment counts
// (social-reindex job). The legacy import left social_posts.commentCount at 0
// and the like counts out of step with the like rows.
import {
	DELETED,
	type mongoose,
	PostLikeModel,
	PostModel,
	ReplyModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
} from "@hype/db";

type ObjectIdT = mongoose.Types.ObjectId;
interface CountRow {
	_id: ObjectIdT;
	n: number;
}
/** A post or a reply with the counts it stores. */
interface Counted {
	_id: ObjectIdT;
	commentCount?: number;
	likeCount?: number;
}
interface Fix {
	updateOne: {
		filter: { _id: ObjectIdT };
		update: { $set: Record<string, number> };
	};
}

const BATCH = 1000;

/**
 * Recompute from the source rows, the same way the write paths count:
 * a post's commentCount = its visible comments (replies too), a comment's =
 * the visible replies right below it, likeCount = likes. Only rows whose
 * stored value is wrong are written, so a run with no drift writes nothing.
 * Guild-only posts are counted like every other. Idempotent.
 */
export async function reindexSocialCounters(
	log: (message: string) => void = () => undefined
): Promise<{ commentsFixed: number; postsFixed: number }> {
	const [comments, answers, likes] = await Promise.all([
		ReplyModel.aggregate<CountRow>([
			{ $match: { deleted: DELETED.visible } },
			{ $group: { _id: "$postId", n: { $sum: 1 } } },
		]),
		ReplyModel.aggregate<CountRow>([
			{ $match: { deleted: DELETED.visible, inReplyToId: { $ne: null } } },
			{ $group: { _id: "$inReplyToId", n: { $sum: 1 } } },
		]),
		PostLikeModel.aggregate<CountRow>([
			{ $group: { _id: "$postId", n: { $sum: 1 } } },
		]),
	]);
	const countOf = (rows: CountRow[]) =>
		new Map(rows.map((r) => [String(r._id), r.n]));
	const commentMap = countOf(comments);
	const answerMap = countOf(answers);
	const likeMap = countOf(likes);
	/** The right counts of a row whose stored ones are wrong. */
	const wrong = (row: Counted, below: ReadonlyMap<string, number>) => {
		const id = String(row._id);
		const set: Record<string, number> = {};
		const commentCount = below.get(id) ?? 0;
		const likeCount = likeMap.get(id) ?? 0;
		if ((row.commentCount ?? 0) !== commentCount) {
			set.commentCount = commentCount;
		}
		if ((row.likeCount ?? 0) !== likeCount) {
			set.likeCount = likeCount;
		}
		return set;
	};

	const postsFixed = await fixAll(
		PostModel.find({}, null, { ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK })
			.select({ _id: 1, commentCount: 1, likeCount: 1 })
			.lean<Counted[]>()
			.cursor(),
		(p) => wrong(p, commentMap),
		(ops) => PostModel.bulkWrite(ops, { ordered: false })
	);
	const commentsFixed = await fixAll(
		ReplyModel.find()
			.select({ _id: 1, commentCount: 1, likeCount: 1 })
			.lean<Counted[]>()
			.cursor(),
		(c) => wrong(c, answerMap),
		(ops) => ReplyModel.bulkWrite(ops, { ordered: false })
	);
	log(`fixed counters on ${postsFixed} posts and ${commentsFixed} comments`);
	return { commentsFixed, postsFixed };
}

async function fixAll<T extends { _id: ObjectIdT }>(
	rows: AsyncIterable<T>,
	diff: (row: T) => Record<string, number>,
	write: (ops: Fix[]) => Promise<unknown>
): Promise<number> {
	let fixed = 0;
	let ops: Fix[] = [];
	for await (const row of rows) {
		const set = diff(row);
		if (Object.keys(set).length === 0) {
			continue;
		}
		ops.push({
			updateOne: { filter: { _id: row._id }, update: { $set: set } },
		});
		fixed += 1;
		if (ops.length >= BATCH) {
			await write(ops);
			ops = [];
		}
	}
	if (ops.length > 0) {
		await write(ops);
	}
	return fixed;
}
