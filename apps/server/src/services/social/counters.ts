// Feed counters: rebuild the denormalised post and comment counts
// (social-reindex job). The legacy import left social_posts.commentCount at 0
// and the like counts out of step with the like rows.
import type { mongoose } from "@hype/db";
import {
	CommentLikeModel,
	CommentModel,
	DELETED,
	PostLikeModel,
	PostModel,
} from "@hype/db";

type ObjectIdT = mongoose.Types.ObjectId;
interface CountRow {
	_id: ObjectIdT;
	n: number;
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
 * post commentCount = visible comments (replies too), post likeCount = post
 * likes, comment likeCount = comment likes. Only rows whose stored value is
 * wrong are written, so a run with no drift writes nothing. Idempotent.
 */
export async function reindexSocialCounters(
	log: (message: string) => void = () => undefined
): Promise<{ commentsFixed: number; postsFixed: number }> {
	const [comments, postLikes, commentLikes] = await Promise.all([
		CommentModel.aggregate<CountRow>([
			{ $match: { deleted: DELETED.visible } },
			{ $group: { _id: "$postId", n: { $sum: 1 } } },
		]),
		PostLikeModel.aggregate<CountRow>([
			{ $group: { _id: "$postId", n: { $sum: 1 } } },
		]),
		CommentLikeModel.aggregate<CountRow>([
			{ $group: { _id: "$commentId", n: { $sum: 1 } } },
		]),
	]);
	const countOf = (rows: CountRow[]) =>
		new Map(rows.map((r) => [String(r._id), r.n]));
	const commentMap = countOf(comments);
	const postLikeMap = countOf(postLikes);
	const commentLikeMap = countOf(commentLikes);

	const postsFixed = await fixAll(
		PostModel.find()
			.select({ _id: 1, commentCount: 1, likeCount: 1 })
			.lean<{ _id: ObjectIdT; commentCount?: number; likeCount?: number }[]>()
			.cursor(),
		(p) => {
			const id = String(p._id);
			const set: Record<string, number> = {};
			const commentCount = commentMap.get(id) ?? 0;
			const likeCount = postLikeMap.get(id) ?? 0;
			if ((p.commentCount ?? 0) !== commentCount) {
				set.commentCount = commentCount;
			}
			if ((p.likeCount ?? 0) !== likeCount) {
				set.likeCount = likeCount;
			}
			return set;
		},
		(ops) => PostModel.bulkWrite(ops, { ordered: false })
	);
	const commentsFixed = await fixAll(
		CommentModel.find()
			.select({ _id: 1, likeCount: 1 })
			.lean<{ _id: ObjectIdT; likeCount?: number }[]>()
			.cursor(),
		(c): Record<string, number> => {
			const likeCount = commentLikeMap.get(String(c._id)) ?? 0;
			return (c.likeCount ?? 0) === likeCount ? {} : { likeCount };
		},
		(ops) => CommentModel.bulkWrite(ops, { ordered: false })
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
