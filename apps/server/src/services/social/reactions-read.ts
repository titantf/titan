// Reads the reactions on activity posts and comments (#6345). Its own file, so
// the lists of posts and comments and ./reactions can all use it.
import type { ReactionGroup } from "@hype/contracts/forum";
import type { Reactable } from "@hype/contracts/reactions";
import { DELETED, type mongoose, PostReactionModel } from "@hype/db";

import { groupsBy, type ReactionRow } from "../forum/reaction-groups";
import type { PostLean } from "./post-fields";

type ObjectIdT = mongoose.Types.ObjectId;

/** Reactions read for one page of posts or comments. */
const PAGE_MAX = 10_000;

/** A post or comment as a list holds it. */
interface Target {
	_id: ObjectIdT;
	reactionCount?: number | null;
}

/**
 * The reactions on these posts or comments by id; one without any is left
 * out. The caller leaves out those whose post has reactions off.
 */
export async function reactionsOn(
	targets: readonly Target[],
	viewerId: string | undefined
): Promise<Map<string, ReactionGroup[]>> {
	const ids = targets.filter((t) => t.reactionCount).map((t) => t._id);
	if (ids.length === 0) {
		return new Map();
	}
	const rows = await PostReactionModel.find({ postId: { $in: ids } })
		.select({ _id: 0, emoji: 1, emoteId: 1, postId: 1, userId: 1 })
		.limit(PAGE_MAX)
		.lean<(ReactionRow & { postId: ObjectIdT })[]>();
	return groupsBy(rows, (row) => row.postId, viewerId);
}

/** The author let people react to it (#6345), and it still shows. */
export const takesReactions = (p: PostLean): boolean =>
	Boolean(p.allowReactions) &&
	p.kind === "user" &&
	(p.deleted ?? 0) === DELETED.visible;

/** What a post says about its reactions, from those of its page. */
export const reactionsOf = (
	p: PostLean,
	reactions: ReadonlyMap<string, ReactionGroup[]>
): Reactable => ({
	allowReactions: takesReactions(p),
	reactions: reactions.get(String(p._id)) ?? [],
});
