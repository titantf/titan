import type { ToggleReactionResponse } from "@hype/contracts/forum";
import { type OwnReaction, withReaction } from "@hype/contracts/reaction-state";
import { useQueryClient } from "@tanstack/react-query";

import { rewardMessage } from "@/lib/forum";
import { keys, paths } from "@/lib/query-keys";
import { mapComment, withLike } from "@/lib/reactions";
import type { ReactionGroup, ThreadDetail } from "@/lib/types";

import { rollback, type Snapshot, snapshot } from "./optimistic";
import { useApiMutation } from "./use-api-mutation";

interface React extends OwnReaction {
	/** The comment; null: the thread itself. */
	commentId: string | null;
}

interface Like {
	commentId: string;
	liked: boolean;
}

/**
 * The viewer's reactions on a thread and its comments, and their likes: shown
 * at once and saved in order. The state asked for goes with each request, so
 * sending one again changes nothing (#6345).
 */
export function useForumReactions(threadId: string) {
	const client = useQueryClient();
	const views = [keys.forumThread(threadId), keys.forumComments(threadId)];
	const scope = `forum-reactions.${threadId}`;

	const setReactions = (
		commentId: string | null,
		change: (groups: ReactionGroup[]) => ReactionGroup[]
	) => {
		if (commentId === null) {
			client.setQueryData<ThreadDetail>(
				keys.forumThread(threadId),
				(detail) => detail && { ...detail, reactions: change(detail.reactions) }
			);
			return;
		}
		client.setQueriesData<unknown>(
			{ queryKey: keys.forumComments(threadId) },
			(data: unknown) =>
				mapComment(data, commentId, (comment) => ({
					...comment,
					reactions: change(comment.reactions ?? []),
				}))
		);
	};
	const setLike = ({ commentId, liked }: Like, likes?: number) =>
		client.setQueriesData<unknown>(
			{ queryKey: keys.forumComments(threadId) },
			(data: unknown) =>
				mapComment(data, commentId, (comment) => {
					const next = withLike(comment, liked);
					return likes === undefined ? next : { ...next, likes };
				})
		);

	const react = useApiMutation<React, ToggleReactionResponse, Snapshot>({
		// The answer has every reaction; after a refusal the lists are read again.
		invalidate: (_vars, data) => (data ? [] : views),
		onError: (_error, _vars, saved) => rollback(client, saved),
		onMutate: async (reaction) => {
			const saved = await snapshot(client, views);
			setReactions(reaction.commentId, (groups) =>
				withReaction(groups, reaction)
			);
			return saved;
		},
		onSuccess: ({ reactions }, { commentId }, { latest }) => {
			if (latest) {
				setReactions(commentId, () => reactions);
			}
		},
		request: ({ commentId, emote, reacted }) => ({
			body: { emoteId: emote.id, reacted },
			method: "PUT",
			path:
				commentId === null
					? paths.forumThreadReactions(threadId)
					: paths.forumCommentReactions(commentId),
		}),
		scope,
		successMessage: ({ reward }) => rewardMessage(reward),
	});

	const like = useApiMutation<
		Like,
		{ liked: boolean; likes: number },
		Snapshot
	>({
		invalidate: (_vars, data) => (data ? [] : views),
		onError: (_error, _vars, saved) => rollback(client, saved),
		onMutate: async (vars) => {
			const saved = await snapshot(client, views);
			setLike(vars);
			return saved;
		},
		onSuccess: ({ liked, likes }, { commentId }, { latest }) => {
			if (latest) {
				setLike({ commentId, liked }, likes);
			}
		},
		request: ({ commentId, liked }) => ({
			body: { liked },
			method: "PUT",
			path: paths.forumCommentLike(commentId),
		}),
		scope,
	});

	return { like: like.mutate, react: react.mutate };
}
