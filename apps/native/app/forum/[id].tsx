import type { OwnReaction } from "@hype/contracts/reaction-state";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native/button";
import { useEffect, useRef, useState } from "react";
import { FlatList, Text, View } from "react-native";

import { Byline, CommentRow } from "@/components/forum/comment-row";
import { ForumText } from "@/components/forum/forum-text";
import { PollCard } from "@/components/forum/poll-card";
import {
	ReactionOverlay,
	ReactionRow,
	type ReactionTarget,
} from "@/components/forum/reactions";
import {
	ReplyComposer,
	type ReplyTarget,
} from "@/components/forum/reply-composer";
import { KeyboardScreen } from "@/components/keyboard-screen";
import { LoadMore, Refresh, StateView, ToggleRow } from "@/components/ui";
import { useApi, useInfiniteApi } from "@/hooks/use-api";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useForumReactions } from "@/hooks/use-forum-reactions";
import { plural } from "@/lib/format";
import {
	deletedThreadNote,
	type ForumRow,
	forumRows,
	postedOffPage,
} from "@/lib/forum";
import { openScreen } from "@/lib/navigate";
import { keys, paths } from "@/lib/query-keys";
import type { Box } from "@/lib/reactions";
import type { ForumComment, ForumCommentList, ThreadDetail } from "@/lib/types";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

/** Rows are measured as they are drawn: a far one takes a few steps. */
const MAX_SCROLL_STEPS = 20;
const SCROLL_STEP_MS = 100;

/** Scrolls the list to `target` once, when its row has loaded. */
function useScrollTo(rows: ForumRow[], target: string | null) {
	const list = useRef<FlatList<ForumRow>>(null);
	const done = useRef<string | null>(null);
	const steps = useRef(0);
	const index = target ? rows.findIndex((row) => row.id === target) : -1;

	useEffect(() => {
		if (index < 0 || done.current === target) {
			return;
		}
		const timer = setTimeout(() => {
			done.current = target;
			steps.current = 0;
			list.current?.scrollToIndex({ index, viewPosition: 0.2 });
		}, SCROLL_STEP_MS);
		return () => clearTimeout(timer);
	}, [index, target]);

	const onScrollToIndexFailed = (info: {
		highestMeasuredFrameIndex: number;
		index: number;
	}) => {
		if (steps.current >= MAX_SCROLL_STEPS) {
			return;
		}
		steps.current += 1;
		list.current?.scrollToIndex({
			animated: false,
			index: Math.max(info.highestMeasuredFrameIndex, 0),
		});
		setTimeout(
			() =>
				list.current?.scrollToIndex({ index: info.index, viewPosition: 0.2 }),
			SCROLL_STEP_MS
		);
	};
	return { list, onScrollToIndexFailed };
}

/** Its author turns the reactions of the thread off, and on again (#6345). */
function AllowReactions({ thread }: { thread: ThreadDetail["thread"] }) {
	const save = useApiMutation<boolean, { allowReactions: boolean }>({
		// The replies follow the thread.
		invalidate: () => [
			keys.forumThread(thread.id),
			keys.forumComments(thread.id),
		],
		request: (allowReactions) => ({
			body: { allowReactions },
			method: "PATCH",
			path: paths.forumThreadOptions(thread.id),
		}),
		successMessage: ({ allowReactions }) =>
			allowReactions
				? "Reactions are on."
				: "Reactions are off. The ones there are kept.",
	});
	const saved = thread.allowReactions !== false;
	return (
		<View className="-mx-4 -mb-4">
			<ToggleRow
				description="Players can add an emoji or emote to it and its replies"
				disabled={save.isPending}
				label="Allow reactions"
				onChange={(on) => save.mutate(on)}
				value={save.isPending ? (save.variables ?? saved) : saved}
			/>
		</View>
	);
}

function ThreadHeader({
	detail,
	onOpenTray,
	onReact,
	onShowAll,
}: {
	detail: ThreadDetail;
	/** Absent, as `onReact`: the viewer cannot react here. */
	onOpenTray?: (anchor: Box) => void;
	onReact?: (reaction: OwnReaction) => void;
	/** Set while only one conversation shows (opened from a notification). */
	onShowAll?: () => void;
}) {
	const { poll, reactions, stats, thread, viewer } = detail;
	const reacted = reactions.reduce((sum, { count }) => sum + count, 0);
	return (
		<View className="gap-3 border-border border-b p-4">
			<Text className="font-bold text-foreground text-xl">{thread.title}</Text>
			<Byline author={thread.author} date={thread.createdAt} />
			<ForumText
				className="text-foreground leading-6"
				html={thread.html}
				numberOfLines={onShowAll ? 3 : undefined}
			/>
			{poll && !onShowAll ? (
				<PollCard
					archived={thread.archived}
					poll={poll}
					signedIn={viewer.signedIn}
					threadId={thread.id}
				/>
			) : null}
			<Text className="text-muted text-xs">
				{plural(stats.views, "view")} · {plural(stats.comments, "comment")} ·{" "}
				{plural(reacted, "reaction")}
			</Text>
			{onShowAll ? null : (
				<ReactionRow
					groups={reactions}
					label="React"
					onOpen={onOpenTray}
					onReact={onReact}
				/>
			)}
			{viewer.isAuthor && viewer.canEdit && !onShowAll ? (
				<AllowReactions thread={thread} />
			) : null}
			{onShowAll ? (
				<Button onPress={onShowAll} size="sm" variant="secondary">
					<Button.Label>Show the whole thread</Button.Label>
				</Button>
			) : null}
		</View>
	);
}

/** Why there is no box to write in. */
function NoReply({ detail }: { detail: ThreadDetail }) {
	const { thread, viewer } = detail;
	if (thread.archived || thread.locked) {
		return (
			<Text className="px-4 py-3 text-center text-muted text-sm">
				This thread is {thread.archived ? "archived" : "locked"}. No further
				replies allowed.
			</Text>
		);
	}
	return viewer.signedIn ? null : (
		<View className="px-4 py-2">
			<Button onPress={() => openScreen("/me")} variant="secondary">
				<Button.Label>Sign in to reply</Button.Label>
			</Button>
		</View>
	);
}

export default function ThreadScreen() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const detail = useApi<ThreadDetail>(paths.forumThread(id));
	const deleted = deletedThreadNote(detail.data?.thread.deleted);
	return deleted ? (
		<View className="flex-1 bg-background">
			<Stack.Screen options={{ title: "Thread" }} />
			<StateView empty={{ icon: "chatbubble-outline", title: deleted }} />
		</View>
	) : (
		<OpenThread />
	);
}

/** What the thread and its comments do with a reaction or a like (#6345). */
function useThreadReactions(id: string, detail: ThreadDetail | undefined) {
	const [target, setTarget] = useState<ReactionTarget | null>(null);
	const { like, react } = useForumReactions(id);
	const viewer = detail?.viewer;
	const canLike = viewer?.signedIn === true && !detail?.thread.archived;
	const canReact = viewer?.canReact === true;
	const groups = detail?.reactions ?? [];

	const onLike = ({ id: commentId, liked }: ForumComment) =>
		like({ commentId, liked: !liked });
	const onOpenTray = (comment: ForumComment, anchor: Box) =>
		setTarget({
			anchor,
			commentId: comment.id,
			groups: comment.reactions ?? [],
			liked: comment.liked,
		});
	const onReact = (comment: ForumComment, reaction: OwnReaction) =>
		react({ ...reaction, commentId: comment.id });

	return {
		comments: {
			onLike: canLike ? onLike : undefined,
			...(canReact ? { onOpenTray, onReact } : {}),
		},
		thread: canReact
			? {
					onOpenTray: (anchor: Box) =>
						setTarget({ anchor, commentId: null, groups }),
					onReact: (reaction: OwnReaction) =>
						react({ ...reaction, commentId: null }),
				}
			: {},
		tray: target ? (
			<ReactionOverlay
				onClose={() => setTarget(null)}
				onLike={(commentId, liked) => like({ commentId, liked })}
				onReact={(commentId, reaction) => react({ ...reaction, commentId })}
				target={target}
			/>
		) : null,
	};
}

function OpenThread() {
	const { comment, id } = useLocalSearchParams<{
		comment?: string;
		id: string;
	}>();
	// The linked comment whose thread the reader asked to see in full.
	const [wholeFor, setWholeFor] = useState<string | null>(null);
	const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null);
	const [posted, setPosted] = useState<string | null>(null);
	// Opened at a comment: its conversation only, on whichever page it is.
	const focus = comment && comment !== wholeFor ? comment : null;
	const detail = useApi<ThreadDetail>(paths.forumThread(id));
	// Top-level comments come in pages of up to 100 (`nextCursor`).
	const comments = useInfiniteApi<ForumComment, ForumCommentList>(
		paths.forumComments(id),
		focus ? { focus } : undefined
	);
	const thread = detail.data?.thread;
	const viewer = detail.data?.viewer;
	const canReply = viewer?.canComment === true;
	const reactions = useThreadReactions(id, detail.data);
	const rows = thread ? forumRows(comments.items) : [];
	const target = posted ?? focus;
	const { list, onScrollToIndexFailed } = useScrollTo(rows, target);

	return (
		<KeyboardScreen>
			<Stack.Screen options={{ title: thread?.title ?? "Thread" }} />
			<FlatList
				className="flex-1 bg-background"
				data={rows}
				keyboardShouldPersistTaps="handled"
				keyExtractor={(row) => row.id}
				ListEmptyComponent={
					thread ? (
						<StateView
							empty={{
								icon: "chatbubble-outline",
								title: focus ? "This comment was removed" : "No comments yet",
							}}
							error={comments.error}
							loading={comments.loading}
							onRetry={comments.refresh}
						/>
					) : (
						<StateView
							error={detail.error}
							loading={detail.loading}
							onRetry={detail.refresh}
						/>
					)
				}
				ListFooterComponent={
					thread ? (
						<LoadMore
							hasMore={comments.hasMore}
							loading={comments.fetchingMore}
							onPress={comments.loadMore}
						/>
					) : null
				}
				ListHeaderComponent={
					detail.data ? (
						<ThreadHeader
							detail={detail.data}
							onShowAll={focus ? () => setWholeFor(focus) : undefined}
							{...reactions.thread}
						/>
					) : null
				}
				onEndReached={thread ? comments.loadMore : undefined}
				onEndReachedThreshold={0.5}
				onScrollToIndexFailed={onScrollToIndexFailed}
				ref={list}
				refreshControl={
					<Refresh
						onRefresh={async () => {
							await Promise.all([detail.refresh(), comments.refresh()]);
						}}
						refreshing={detail.refreshing}
					/>
				}
				renderItem={({ item }) => (
					<CommentRow
						highlighted={item.id === target}
						onReply={
							canReply
								? ({ author, id: commentId }) =>
										setReplyTo({ id: commentId, name: author.name })
								: undefined
						}
						row={item}
						{...reactions.comments}
					/>
				)}
			/>
			{reactions.tray}
			{canReply ? (
				<ReplyComposer
					onCancelReply={() => setReplyTo(null)}
					onPosted={(created) => {
						setReplyTo(null);
						setPosted(created.id);
						if (created.parentId) {
							return;
						}
						// The newest one is last: while its page is not loaded, the
						// thread opens at it, as from a notification.
						const unseen = focus
							? postedOffPage(comments.firstPage)
							: comments.hasMore;
						if (unseen) {
							router.setParams({ comment: created.id });
						} else if (focus) {
							// Not part of the one conversation shown.
							setWholeFor(focus);
						}
					}}
					onRestored={(saved) => setReplyTo((current) => current ?? saved)}
					replyTo={replyTo}
					threadId={id}
				/>
			) : null}
			{detail.data && !canReply ? <NoReply detail={detail.data} /> : null}
		</KeyboardScreen>
	);
}
