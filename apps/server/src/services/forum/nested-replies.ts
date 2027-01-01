// Replies saved under another reply, as the old forum's import left them.
import { ForumCommentModel } from "@hype/db";

import type { ObjectId } from "./mongo";

interface ReplyRow {
	_id: ObjectId;
	inReplyToId?: ObjectId | null;
	parentId: ObjectId;
}

/**
 * A thread page loads only the replies right under a top-level comment, so a
 * reply under another reply never shows. Moves each one under its top-level
 * comment and keeps the reply it answers, the way new replies are saved.
 */
export async function liftNestedReplies(): Promise<number> {
	const replies = await ForumCommentModel.find({ parentId: { $ne: null } })
		.select({ inReplyToId: 1, parentId: 1 })
		.lean<ReplyRow[]>();
	const parentOf = new Map(replies.map((r) => [String(r._id), r.parentId]));
	const topOf = (reply: ReplyRow): ObjectId | null => {
		const seen = new Set([String(reply._id)]);
		let top = reply.parentId;
		for (;;) {
			const above = parentOf.get(String(top));
			if (!above) {
				return top;
			}
			// Replies that answer each other in a circle have no top comment.
			if (seen.has(String(top))) {
				return null;
			}
			seen.add(String(top));
			top = above;
		}
	};
	const ops = replies.flatMap((reply) => {
		const top = topOf(reply);
		if (!top || String(top) === String(reply.parentId)) {
			return [];
		}
		return [
			{
				updateOne: {
					filter: { _id: reply._id, parentId: reply.parentId },
					update: {
						$set: {
							inReplyToId: reply.inReplyToId ?? reply.parentId,
							parentId: top,
						},
					},
				},
			},
		];
	});
	if (ops.length === 0) {
		return 0;
	}
	const { modifiedCount } = await ForumCommentModel.bulkWrite(ops, {
		ordered: false,
	});
	return modifiedCount;
}
