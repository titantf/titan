import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native/button";
import { useEffect, useRef, useState } from "react";
import { FlatList, Text, View } from "react-native";

import { Byline, CommentRow } from "@/components/forum/comment-row";
import { ForumText } from "@/components/forum/forum-text";
import { PollCard } from "@/components/forum/poll-card";
import {
	ReplyComposer,
	type ReplyTarget,
} from "@/components/forum/reply-composer";
import { KeyboardScreen } from "@/components/keyboard-screen";
import { LoadMore, Refresh, StateView } from "@/components/ui";
import { useApi, useInfiniteApi } from "@/hooks/use-api";
import { plural } from "@/lib/format";
import { deletedThreadNote, type ForumRow, forumRows } from "@/lib/forum";
import { paths } from "@/lib/query-keys";
import type { ForumComment, ForumCommentList, ThreadDetail } from "@/lib/types";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

/** Top-level comments on one page, oldest first (the server's most). */
const COMMENTS_PER_PAGE = 100;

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

function ThreadHeader({
	detail,
	onShowAll,
}: {
	detail: ThreadDetail;
	/** Set while only one conversation shows (opened from a notification). */
	onShowAll?: () => void;
}) {
	const { poll, stats, thread, viewer } = detail;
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
				{plural(stats.reactions, "reaction")}
			</Text>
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
			<Text className="px-4 pt-3 text-center text-muted text-sm">
				This thread is {thread.archived ? "archived" : "locked"}. No further
				replies allowed.
			</Text>
		);
	}
	return viewer.signedIn ? null : (
		<View className="px-3 pt-2">
			<Button onPress={() => router.push("/me")} variant="secondary">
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
	const canReply = detail.data?.viewer.canComment === true;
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
					/>
				)}
			/>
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
							? (detail.data?.stats.comments ?? 0) >= COMMENTS_PER_PAGE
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
