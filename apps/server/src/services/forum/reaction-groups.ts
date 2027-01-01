// Reactions as the API shows them: grouped by emote or emoji, with who
// reacted. A thread's own, or those of a whole page of replies in one read
// (#1235). Posts and comments of the feed use the same groups (#6345).
import type { EmoteLite, ReactionGroup } from "@hype/contracts/forum";
import { ForumCommentReactionModel, ForumReactionModel } from "@hype/db";
import { authorOf, type ForumAuthor, loadAuthors } from "./authors";
import { findEmotesByIds } from "./emotes";
import type { ObjectId } from "./mongo";

/** Reactions read for one thread. */
const THREAD_MAX = 5000;
/** Reactions read for one page of replies. */
const REPLIES_MAX = 10_000;

export interface ReactionRow {
	/** A standard emoji (#6344): it names itself and has no picture. */
	emoji?: string | null;
	emoteId: ObjectId;
	userId: ObjectId;
}

interface Names {
	authors: Map<string, ForumAuthor>;
	emotes: Map<string, EmoteLite>;
}

async function namesOf(rows: readonly ReactionRow[]): Promise<Names> {
	const [authors, emotes] = await Promise.all([
		loadAuthors(rows.map((r) => r.userId)),
		findEmotesByIds(rows.filter((r) => !r.emoji).map((r) => r.emoteId)),
	]);
	return { authors, emotes };
}

/** One group per emote, the most used first. */
function groupByEmote(
	rows: readonly ReactionRow[],
	{ authors, emotes }: Names,
	viewerId: string | undefined
): ReactionGroup[] {
	const groups = new Map<string, ReactionGroup>();
	for (const row of rows) {
		const key = String(row.emoteId);
		const emote = emotes.get(key) ?? {
			id: row.emoji || key,
			image: "",
			mine: false,
			name: row.emoji || "unknown",
		};
		const group = groups.get(key) ?? {
			count: 0,
			emote,
			mine: false,
			reactors: [],
		};
		group.count += 1;
		group.reactors.push(authorOf(authors, row.userId).name);
		if (viewerId && String(row.userId) === viewerId) {
			group.mine = true;
		}
		groups.set(key, group);
	}
	return [...groups.values()].sort(
		(a, b) => b.count - a.count || a.emote.name.localeCompare(b.emote.name)
	);
}

/** The groups of `rows` by what they are on; one without any is left out. */
export async function groupsBy<T extends ReactionRow>(
	rows: readonly T[],
	targetOf: (row: T) => ObjectId,
	viewerId?: string
): Promise<Map<string, ReactionGroup[]>> {
	if (rows.length === 0) {
		return new Map();
	}
	const names = await namesOf(rows);
	const byTarget = Map.groupBy(rows, (row) => String(targetOf(row)));
	return new Map(
		[...byTarget].map(([id, own]) => [id, groupByEmote(own, names, viewerId)])
	);
}

/** The reactions on a thread. */
export async function threadReactions(
	threadId: ObjectId,
	viewerId?: string
): Promise<ReactionGroup[]> {
	const rows = await ForumReactionModel.find({ threadId })
		.select({ emoji: 1, emoteId: 1, userId: 1 })
		.limit(THREAD_MAX)
		.lean<ReactionRow[]>();
	return rows.length === 0
		? []
		: groupByEmote(rows, await namesOf(rows), viewerId);
}

/** The reactions on these replies by reply id; one without any is left out. */
export async function replyReactions(
	commentIds: readonly ObjectId[],
	viewerId?: string
): Promise<Map<string, ReactionGroup[]>> {
	const rows = await ForumCommentReactionModel.find({
		commentId: { $in: [...commentIds] },
	})
		.select({ _id: 0, commentId: 1, emoji: 1, emoteId: 1, userId: 1 })
		.limit(REPLIES_MAX)
		.lean<(ReactionRow & { commentId: ObjectId })[]>();
	return groupsBy(rows, (row) => row.commentId, viewerId);
}
