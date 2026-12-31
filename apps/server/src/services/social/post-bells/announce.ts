// The hook of a new activity post (#5094). Kept free of the other services so
// the one that makes posts can import it.
import { FollowModel, type mongoose, PostNoticeModel } from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;

/**
 * Hands a new post to the `post-bells` job (./run.ts), which tells the
 * followers who turned the bell of its author on. In the transaction that
 * makes the post, so no post is lost and the author waits for one lookup, not
 * for the followers. A post in a guestbook (#1552) is for its owner, who
 * hears about it another way.
 */
export async function ringPostBells(
	post: {
		_id: ObjectId;
		authorId?: ObjectId | null;
		guestbookOfId?: ObjectId | null;
	},
	session: mongoose.ClientSession
): Promise<void> {
	if (!post.authorId || post.guestbookOfId) {
		return;
	}
	const wanted = await FollowModel.exists({
		followeeId: post.authorId,
		postBellAt: { $exists: true },
	}).session(session);
	if (wanted) {
		await PostNoticeModel.create([{ postId: post._id }], { session });
	}
}
