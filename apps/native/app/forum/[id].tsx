import { Stack, useLocalSearchParams } from "expo-router";
import { FlatList, Text, View } from "react-native";

import { Avatar, LoadMore, Refresh, StateView } from "@/components/ui";
import { useApi, useInfiniteApi } from "@/hooks/use-api";
import { formatNumber, htmlToText, timeAgo } from "@/lib/format";
import type {
	ForumAuthor,
	ForumComment,
	ForumCommentList,
	ThreadDetail,
} from "@/lib/types";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

function Byline({ author, date }: { author: ForumAuthor; date: string }) {
	return (
		<View className="flex-row items-center gap-2">
			<Avatar size={24} uri={author.avatar} />
			<Text className="text-foreground text-sm font-medium">{author.name}</Text>
			<Text className="text-muted text-xs">{timeAgo(date)}</Text>
		</View>
	);
}

function CommentView({
	comment,
	depth = 0,
}: {
	comment: ForumComment;
	depth?: number;
}) {
	return (
		<View
			className="border-border gap-2 border-b py-3 pr-4"
			style={{ paddingLeft: 16 + Math.min(depth, 3) * 16 }}
		>
			<Byline author={comment.author} date={comment.createdAt} />
			<Text className="text-foreground text-sm leading-5" selectable>
				{htmlToText(comment.html)}
			</Text>
			{comment.likes > 0 ? (
				<Text className="text-muted text-xs">
					{formatNumber(comment.likes)} likes
				</Text>
			) : null}
			{comment.replies.map((reply) => (
				<CommentView comment={reply} depth={depth + 1} key={reply.id} />
			))}
		</View>
	);
}

export default function ThreadScreen() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const detail = useApi<ThreadDetail>(
		`/api/forum/threads/${encodeURIComponent(id)}`
	);
	// Top-level comments come in pages of up to 100 (`nextCursor`).
	const comments = useInfiniteApi<ForumComment, ForumCommentList>(
		`/api/forum/threads/${encodeURIComponent(id)}/comments`
	);
	const thread = detail.data?.thread;

	return (
		<>
			<Stack.Screen options={{ title: thread?.title ?? "Thread" }} />
			<FlatList
				className="bg-background flex-1"
				data={thread ? comments.items : []}
				keyExtractor={(item) => item.id}
				ListEmptyComponent={
					thread ? (
						<StateView
							empty={{ icon: "chatbubble-outline", title: "No comments yet" }}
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
					thread ? (
						<View className="border-border gap-3 border-b p-4">
							<Text className="text-foreground text-xl font-bold">
								{thread.title}
							</Text>
							<Byline author={thread.author} date={thread.createdAt} />
							<Text className="text-foreground leading-6" selectable>
								{htmlToText(thread.html)}
							</Text>
							<Text className="text-muted text-xs">
								{formatNumber(detail.data?.stats.views ?? 0)} views ·{" "}
								{formatNumber(detail.data?.stats.comments ?? 0)} comments ·{" "}
								{formatNumber(detail.data?.stats.reactions ?? 0)} reactions
							</Text>
						</View>
					) : null
				}
				onEndReached={thread ? comments.loadMore : undefined}
				onEndReachedThreshold={0.5}
				refreshControl={
					<Refresh
						onRefresh={async () => {
							await Promise.all([detail.refresh(), comments.refresh()]);
						}}
						refreshing={detail.refreshing}
					/>
				}
				renderItem={({ item }) => <CommentView comment={item} />}
			/>
		</>
	);
}
