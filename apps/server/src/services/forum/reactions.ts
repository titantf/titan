// Emote reactions on threads (legacy react_thread.php) and on replies (#1235):
// one set of rules for both. Adding notifies the author once a day per player
// and pays the daily react reward (2 gems). Archived and locked threads keep
// their reactions, and those of their replies, read-only; a thread whose
// author turned reactions off shows and takes none (#6345).
import type {
	ReactionGroup,
	ToggleReactionResponse,
} from "@hype/contracts/forum";
import {
	FORUM_SCORE,
	ForumCommentReactionModel,
	ForumReactionModel,
	ForumThreadModel,
	NotificationModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { assertNotBlocked } from "../social/block-checks";
import { assertNotArchived } from "./archive";
import { findComment, isShown } from "./comment-likes";
import { commentNotFound, ForumError, isDuplicateKey } from "./errors";
import { type ClientSession, type ObjectId, Types } from "./mongo";
import { type ForumNotificationInput, notifyForum, quote } from "./notify";
import { replyReactions, threadReactions } from "./reaction-groups";
import {
	assertFits,
	type Reacted,
	reactionKey,
	reactionKeyBesideLike,
	reactionsOff,
	storedKey,
} from "./reaction-key";
import { claimDailyForumReward } from "./rewards";
import { findThread, type ThreadDoc, type Viewer } from "./shared";

/** One "reacted to your …" per player and thread or reply in this time. */
export const REACTION_NOTIFY_WINDOW_MS = 86_400_000;

type Reactor = Viewer & { name?: string };

/** One player's one emote on a thread or a reply. */
interface Reaction {
	add: (session: ClientSession) => Promise<void>;
	/** Throws for what nobody can react with (any more); asked before adding. */
	assertReal: () => Promise<unknown>;
	exists: (session: ClientSession) => Promise<boolean>;
	/** Everyone's reactions there, as the answer shows them. */
	groups: () => Promise<ReactionGroup[]>;
	/** What its author is told. */
	note: ForumNotificationInput;
	reacted: (session: ClientSession) => Promise<Reacted>;
	/** False: it was not there. */
	remove: (session: ClientSession) => Promise<boolean>;
}

/** Archived and locked threads take no reactions, and no awards (#172). */
export function assertOpen(
	thread: ThreadDoc,
	lockedText = "This thread is locked. Its reactions can no longer be changed."
): void {
	assertNotArchived(thread);
	if (thread.locked) {
		throw new ForumError(403, "THREAD_LOCKED", lockedText);
	}
}

/** What reactions need besides an open thread: its author's switch. */
function assertReactable(thread: ThreadDoc): void {
	assertOpen(thread);
	if (thread.allowReactions === false) {
		throw reactionsOff();
	}
}

/** Tells the author, unless they heard it today. */
async function notifyAuthor(
	note: ForumNotificationInput,
	userId: ObjectId,
	session: ClientSession
): Promise<void> {
	if (String(note.recipientId) === String(userId)) {
		return;
	}
	const told = await NotificationModel.exists({
		// Reads only the author's recent notifications, not all of them.
		createdAt: { $gte: new Date(Date.now() - REACTION_NOTIFY_WINDOW_MS) },
		"payload.commentId": note.commentId ? String(note.commentId) : null,
		"payload.threadId": String(note.threadId),
		recipientId: note.recipientId,
		senderId: userId,
		type: note.type,
	}).session(session);
	if (!told) {
		await notifyForum([note], session);
	}
}

/**
 * Sets a reaction to `desired`, or toggles it when that is left out. Pays and
 * notifies only when one is added. A player its author blocked adds none.
 */
async function setReaction(
	reaction: Reaction,
	{ emoteId, userId }: { emoteId: ObjectId; userId: ObjectId },
	desired: boolean | undefined
): Promise<ToggleReactionResponse> {
	const outcome = await withTransaction(async (session) => {
		if (desired === true) {
			if (await reaction.exists(session)) {
				return { reacted: true, reward: null };
			}
		} else if ((await reaction.remove(session)) || desired === false) {
			return { reacted: false, reward: null };
		}
		await reaction.assertReal();
		await assertNotBlocked(userId, reaction.note.recipientId);
		assertFits(await reaction.reacted(session), emoteId);
		await reaction.add(session);
		await notifyAuthor(reaction.note, userId, session);
		const reward = await claimDailyForumReward(userId, "forumReact", {
			refId: String(reaction.note.commentId ?? reaction.note.threadId),
			session,
		});
		return { reacted: true, reward };
	}).catch((error: unknown) => {
		if (isDuplicateKey(error)) {
			return { reacted: true, reward: null };
		}
		throw error;
	});
	return { ...outcome, reactions: await reaction.groups() };
}

/**
 * Toggle an emote reaction on a thread. Adding: +0.1 score. Removing reverts
 * the score, so toggling can no longer inflate trending (legacy added 0.1
 * every call).
 */
export async function toggleReaction(
	viewer: Reactor,
	param: string,
	reactionId: string,
	/** Explicit target state (PUT — safe to retry); omitted → toggle. */
	desired?: boolean
): Promise<ToggleReactionResponse> {
	const thread = await findThread(param);
	assertReactable(thread);
	const { emoji, emoteId } = storedKey(reactionId);
	const userId = new Types.ObjectId(viewer.id);
	const key = {
		emoteId,
		threadId: thread._id,
		userId,
	};
	const count = async (by: 1 | -1, session: ClientSession) => {
		await ForumThreadModel.updateOne(
			{ _id: thread._id },
			{ $inc: { reactionCount: by, score: by * FORUM_SCORE.reaction } },
			{ session }
		);
	};
	return setReaction(
		{
			add: async (session) => {
				await ForumReactionModel.create([{ ...key, emoji }], { session });
				await count(1, session);
			},
			assertReal: () => reactionKey(reactionId),
			exists: async (session) =>
				Boolean(await ForumReactionModel.exists(key).session(session)),
			groups: () => threadReactions(thread._id, viewer.id),
			note: {
				message: `${viewer.name ?? "Someone"} reacted to your thread: "${quote(thread.title)}"`,
				recipientId: thread.authorId,
				senderId: userId,
				threadId: thread._id,
				title: "New Reaction",
				type: "forum.reaction",
			},
			reacted: async (session) => {
				const { threadId } = key;
				return {
					kinds: await ForumReactionModel.distinct("emoteId", {
						threadId,
					}).session(session),
					own: await ForumReactionModel.countDocuments({
						threadId,
						userId,
					}).session(session),
				};
			},
			remove: async (session) => {
				const removed = await ForumReactionModel.deleteOne(key, { session });
				if (removed.deletedCount === 0) {
					return false;
				}
				await count(-1, session);
				return true;
			},
		},
		key,
		desired
	);
}

/**
 * Sets an emote reaction on a reply, at any depth (#1235). A deleted reply,
 * or one under a deleted comment, takes none.
 */
export async function setReplyReaction(
	viewer: Reactor,
	commentId: string,
	reactionId: string,
	reacted: boolean
): Promise<ToggleReactionResponse> {
	const comment = await findComment(commentId);
	if (!(await isShown(comment))) {
		throw commentNotFound();
	}
	assertReactable(await findThread(String(comment.threadId)));
	const { emoji, emoteId } = storedKey(reactionId);
	const userId = new Types.ObjectId(viewer.id);
	const key = {
		commentId: comment._id,
		emoteId,
		userId,
	};
	return setReaction(
		{
			add: async (session) => {
				await ForumCommentReactionModel.create([{ ...key, emoji }], {
					session,
				});
			},
			assertReal: () => reactionKeyBesideLike(reactionId),
			exists: async (session) =>
				Boolean(await ForumCommentReactionModel.exists(key).session(session)),
			groups: async () =>
				(await replyReactions([comment._id], viewer.id)).get(
					String(comment._id)
				) ?? [],
			note: {
				commentId: comment._id,
				message: `${viewer.name ?? "Someone"} reacted to your reply: "${quote(comment.message)}"`,
				recipientId: comment.authorId,
				senderId: userId,
				threadId: comment.threadId,
				title: "New Reaction",
				type: "forum.reaction",
			},
			reacted: async (session) => ({
				kinds: await ForumCommentReactionModel.distinct("emoteId", {
					commentId: key.commentId,
				}).session(session),
				own: await ForumCommentReactionModel.countDocuments({
					commentId: key.commentId,
					userId,
				}).session(session),
			}),
			remove: async (session) => {
				const removed = await ForumCommentReactionModel.deleteOne(key, {
					session,
				});
				return removed.deletedCount > 0;
			},
		},
		key,
		reacted
	);
}
