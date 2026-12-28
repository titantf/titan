// Which Discord messages have a post on the starboard. The bot asks before it
// posts, so a restart never makes a second post for a message, and a post staff
// deleted (postId null) is not made again (titantf/titan#4198).
import { DiscordStarPostModel } from "@hype/db";

/** The post of a message; with `postId` it is written down first. */
export async function starPost(
	messageId: string,
	postId?: string | null
): Promise<{ posted: boolean; postId: string | null }> {
	if (postId !== undefined) {
		await DiscordStarPostModel.updateOne(
			{ messageId },
			{ $set: { postId } },
			{ upsert: true }
		);
		return { posted: true, postId };
	}
	const row = await DiscordStarPostModel.findOne(
		{ messageId },
		{ postId: 1 }
	).lean();
	return { posted: row !== null, postId: row?.postId ?? null };
}
