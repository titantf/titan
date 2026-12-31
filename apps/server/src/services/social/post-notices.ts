// The notifications of posts and comments that are gone (#4427): their link is
// dead and they quote what was taken away, so every removal takes them out of
// the inboxes. Database only, so the guild services can import it.
import { type mongoose, NotificationModel } from "@hype/db";

type Session = mongoose.ClientSession;

/** An award stays, it is what the player got. */
const KEPT = { $ne: "social.award" };

/** Those of one removed post, or of one comment on it. */
export async function dropNotices(
	{ commentId, postId }: { commentId?: unknown; postId: unknown },
	session: Session
): Promise<void> {
	const id = String(commentId);
	await NotificationModel.deleteMany(
		{
			"payload.postId": String(postId),
			type: KEPT,
			...(commentId
				? { $or: [{ "payload.commentId": id }, { "payload.targetId": id }] }
				: {}),
		},
		{ session }
	);
}

/** Those of posts removed together (a disbanded guild). */
export async function dropNoticesOfPosts(
	posts: readonly { _id: unknown }[],
	session: Session
): Promise<void> {
	if (posts.length === 0) {
		return;
	}
	await NotificationModel.deleteMany(
		{ "payload.postId": { $in: posts.map((p) => String(p._id)) }, type: KEPT },
		{ session }
	);
}
