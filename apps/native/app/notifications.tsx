import Ionicons from "@expo/vector-icons/Ionicons";
import { useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { Button } from "heroui-native/button";
import { useThemeColor } from "heroui-native/hooks";
import { FlatList, Pressable, Text, View } from "react-native";

import { LoadMore, Refresh, SignInPrompt, StateView } from "@/components/ui";
import { rollback, snapshot } from "@/hooks/optimistic";
import { useInfiniteApi } from "@/hooks/use-api";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useMe, useUserId } from "@/hooks/use-me";
import { useNow } from "@/hooks/use-now";
import {
	type InfiniteData,
	type ItemsPage,
	mapInfiniteItems,
} from "@/lib/cache";
import { timeAgo } from "@/lib/format";
import { openLink, openScreen } from "@/lib/navigate";
import { notificationMessage } from "@/lib/notification-text";
import { keys, paths } from "@/lib/query-keys";
import type { Me, NotificationItem } from "@/lib/types";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

type ReadVars = { all: true } | { ids: string[] };

/** Mark one / all read with an optimistic dot + unread badge update. */
function useMarkRead() {
	const queryClient = useQueryClient();
	return useApiMutation<
		ReadVars,
		unknown,
		Awaited<ReturnType<typeof snapshot>>
	>({
		invalidate: () => [keys.notifications(), keys.me()],
		onError: (_error, _vars, saved) => rollback(queryClient, saved),
		onMutate: async (vars) => {
			const saved = await snapshot(queryClient, [
				keys.notifications(),
				keys.me(),
			]);
			const ids = "ids" in vars ? new Set(vars.ids) : null;
			let changed = 0;
			queryClient.setQueryData<InfiniteData<ItemsPage<NotificationItem>>>(
				keys.notifications(),
				(data) =>
					mapInfiniteItems(data, (n) => {
						if (n.read || (ids && !ids.has(n.id))) {
							return n;
						}
						changed += 1;
						return { ...n, read: true };
					})
			);
			queryClient.setQueryData<Me>(keys.me(), (me) =>
				me
					? {
							...me,
							unreadNotifications: ids
								? Math.max(0, me.unreadNotifications - changed)
								: 0,
						}
					: me
			);
			return saved;
		},
		request: (body) => ({
			body,
			method: "POST",
			path: paths.notificationsRead,
		}),
	});
}

function NotificationRow({
	item,
	onPress,
}: {
	item: NotificationItem;
	onPress: () => void;
}) {
	const now = useNow();
	const message = notificationMessage(item.message);
	return (
		<Pressable
			accessibilityHint={
				item.href ? "Opens it and marks it read" : "Marks it read"
			}
			accessibilityLabel={`${item.read ? "" : "Unread. "}${item.title}. ${message}. ${timeAgo(item.createdAt, now)}`}
			accessibilityRole="button"
			className="flex-row gap-3 border-border border-b px-4 py-3 active:opacity-60"
			onPress={onPress}
		>
			<View
				className={`mt-1.5 h-2 w-2 rounded-full ${item.read ? "bg-transparent" : "bg-foreground"}`}
			/>
			<View className="flex-1 gap-0.5">
				<Text
					className={`text-foreground text-sm ${item.read ? "" : "font-semibold"}`}
				>
					{item.title}
				</Text>
				{message ? <Text className="text-muted text-sm">{message}</Text> : null}
				<Text className="text-muted text-xs">
					{timeAgo(item.createdAt, now)}
				</Text>
			</View>
		</Pressable>
	);
}

function SettingsButton() {
	const foreground = useThemeColor("foreground");
	return (
		<Pressable
			accessibilityLabel="Push notification settings"
			accessibilityRole="button"
			className="px-2 active:opacity-60"
			hitSlop={8}
			onPress={() => openScreen("/settings/notifications")}
		>
			<Ionicons color={foreground} name="settings-outline" size={20} />
		</Pressable>
	);
}

export default function NotificationsScreen() {
	const userId = useUserId();
	const list = useInfiniteApi<NotificationItem>(
		userId ? paths.notifications : null
	);
	const markRead = useMarkRead();
	const me = useMe();

	if (!userId) {
		return <SignInPrompt message="Sign in to see your notifications." />;
	}

	// The badge counts all of them, also those on pages not loaded yet.
	const hasUnread =
		(me.data?.unreadNotifications ?? 0) > 0 || list.items.some((n) => !n.read);
	const open = (item: NotificationItem) => {
		if (!item.read) {
			markRead.mutate({ ids: [item.id] });
		}
		if (item.href) {
			openLink(item.href);
		}
	};

	return (
		<FlatList
			className="flex-1 bg-background"
			data={list.items}
			keyExtractor={(item) => item.id}
			ListEmptyComponent={
				<StateView
					empty={{
						icon: "notifications-outline",
						title: "You're all caught up",
					}}
					error={list.error}
					loading={list.loading}
					onRetry={list.refresh}
				/>
			}
			ListFooterComponent={
				<LoadMore
					hasMore={list.hasMore}
					loading={list.fetchingMore}
					onPress={list.loadMore}
				/>
			}
			ListHeaderComponent={
				<>
					<Stack.Screen options={{ headerRight: () => <SettingsButton /> }} />
					{hasUnread ? (
						<View className="flex-row justify-end px-4 pt-3 pb-1">
							<Button
								isDisabled={markRead.isPending}
								onPress={() => markRead.mutate({ all: true })}
								size="sm"
								variant="secondary"
							>
								<Button.Label>Mark all read</Button.Label>
							</Button>
						</View>
					) : null}
				</>
			}
			onEndReached={list.loadMore}
			onEndReachedThreshold={0.4}
			refreshControl={
				<Refresh onRefresh={list.refresh} refreshing={list.refreshing} />
			}
			renderItem={({ item }) => (
				<NotificationRow item={item} onPress={() => open(item)} />
			)}
		/>
	);
}
