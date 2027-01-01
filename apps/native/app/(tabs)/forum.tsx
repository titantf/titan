import Ionicons from "@expo/vector-icons/Ionicons";
import { useIsFocused } from "expo-router";
import { useThemeColor } from "heroui-native/hooks";
import { FlatList, Pressable, Text, View } from "react-native";

import { Avatar, LoadMore, Refresh, StateView } from "@/components/ui";
import { useApi, useInfiniteApi } from "@/hooks/use-api";
import { useNow } from "@/hooks/use-now";
import { formatCompact, plural, timeAgo } from "@/lib/format";
import { pinnedFirst } from "@/lib/forum";
import { openScreen } from "@/lib/navigate";
import { paths } from "@/lib/query-keys";
import { nextPageParam } from "@/lib/request";
import type { ThreadFeedPage, ThreadListItem } from "@/lib/types";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

/** One spoken label for the row (title, author, time, counts). */
function threadRowLabel(thread: ThreadListItem, now: number): string {
	return [
		thread.pinned ? "Pinned" : null,
		thread.locked ? "Locked" : null,
		thread.title,
		`by ${thread.author.name}`,
		timeAgo(thread.lastActivityAt, now),
		plural(thread.comments, "comment"),
	]
		.filter(Boolean)
		.join(", ");
}

function ThreadRow({ thread }: { thread: ThreadListItem }) {
	const now = useNow();
	const muted = useThemeColor("muted");
	return (
		<Pressable
			accessibilityHint="Opens the thread"
			accessibilityLabel={threadRowLabel(thread, now)}
			accessibilityRole="button"
			className="gap-1.5 border-border border-b px-4 py-3 active:opacity-60"
			onPress={() =>
				openScreen({ params: { id: thread.id }, pathname: "/forum/[id]" })
			}
		>
			<View className="flex-row items-center gap-2">
				{thread.pinned ? (
					<Ionicons color={muted} name="bookmark" size={14} />
				) : null}
				{thread.locked ? (
					<Ionicons color={muted} name="lock-closed" size={12} />
				) : null}
				<Text
					className="flex-1 font-semibold text-foreground text-sm"
					numberOfLines={2}
				>
					{thread.title}
				</Text>
			</View>
			{thread.excerpt ? (
				<Text className="text-muted text-sm" numberOfLines={2}>
					{thread.excerpt}
				</Text>
			) : null}
			<View className="flex-row items-center gap-2">
				<Avatar size={16} uri={thread.author.avatar} />
				<Text className="flex-1 text-muted text-xs" numberOfLines={1}>
					{thread.author.name} · {timeAgo(thread.lastActivityAt, now)}
				</Text>
				<Ionicons color={muted} name="chatbubble-outline" size={12} />
				<Text className="text-muted text-xs tabular-nums">
					{formatCompact(thread.comments)}
				</Text>
				<Ionicons color={muted} name="eye-outline" size={12} />
				<Text className="text-muted text-xs tabular-nums">
					{formatCompact(thread.views)}
				</Text>
			</View>
		</Pressable>
	);
}

const FEED_QUERY = { feed: "recent", limit: 20 } as const;

export default function ForumScreen() {
	// Every loaded page lives in the (persisted) query cache: a refetch of
	// page 1 or a pull-to-refresh keeps the pages below it.
	const subscribed = useIsFocused();
	const feed = useInfiniteApi<ThreadListItem, ThreadFeedPage>(
		paths.forumThreads,
		FEED_QUERY,
		{ nextPage: nextPageParam, subscribed }
	);
	const pinned = useApi<{ items: ThreadListItem[] }>(
		paths.forumPinned,
		undefined,
		{ subscribed }
	);

	return (
		<FlatList
			className="flex-1 bg-background"
			data={pinnedFirst(pinned.data?.items, feed.items)}
			keyExtractor={(item) => item.id}
			ListEmptyComponent={
				<StateView
					empty={{ icon: "chatbubbles-outline", title: "No threads yet" }}
					error={feed.error}
					loading={feed.loading}
					onRetry={feed.refresh}
				/>
			}
			ListFooterComponent={
				<LoadMore
					hasMore={feed.hasMore}
					loading={feed.fetchingMore}
					onPress={feed.loadMore}
				/>
			}
			onEndReached={feed.loadMore}
			onEndReachedThreshold={0.5}
			refreshControl={
				<Refresh
					onRefresh={async () => {
						await Promise.all([feed.refresh(), pinned.refresh()]);
					}}
					refreshing={feed.refreshing}
				/>
			}
			renderItem={({ item }) => <ThreadRow thread={item} />}
		/>
	);
}
