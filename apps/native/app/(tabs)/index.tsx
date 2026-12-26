import { describeActivity } from "@hype/contracts/activity-text";
import { router, useIsFocused } from "expo-router";
import { FlatList, Text, View } from "react-native";

import { Stat } from "@/components/stat";
import {
	Avatar,
	LinkRow,
	Refresh,
	SectionTitle,
	StateView,
} from "@/components/ui";
import { UpdateNotice } from "@/components/update-notice";
import { useApi } from "@/hooks/use-api";
import { useNow } from "@/hooks/use-now";
import { formatCompact, formatNumber, timeAgo } from "@/lib/format";
import { paths } from "@/lib/query-keys";
import type { ActivityItem, HomeResponse, PlayerCount } from "@/lib/types";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

function ActivityRow({ item, text }: { item: ActivityItem; text: string }) {
	const now = useNow();
	return (
		<View className="flex-row items-center gap-3 border-border border-b px-4 py-3">
			<Avatar size={28} uri={item.actor?.avatar} />
			<View className="flex-1">
				{item.actor ? (
					<Text
						className="font-medium text-foreground text-sm"
						numberOfLines={1}
					>
						{item.actor.name}
					</Text>
				) : null}
				<Text className="text-muted text-sm" numberOfLines={2}>
					{text}
				</Text>
			</View>
			<Text className="text-muted text-xs">{timeAgo(item.createdAt, now)}</Text>
		</View>
	);
}

export default function HomeScreen() {
	// A visited tab stays mounted: hidden, it does not refetch.
	const subscribed = useIsFocused();
	const home = useApi<HomeResponse>("/api/core/home", undefined, {
		subscribed,
	});
	const count = useApi<PlayerCount>(paths.playerCount, undefined, {
		subscribed,
	});
	// The website's sentences; a kind without one is not shown to players.
	const activities = (home.data?.activities ?? []).flatMap((item) => {
		const text = describeActivity(item)?.text;
		return text ? [{ item, text }] : [];
	});
	const refresh = async () => {
		await Promise.all([home.refresh(), count.refresh()]);
	};

	const header = (
		<View>
			<UpdateNotice />
			<View className="gap-1 px-4 pt-4">
				<Text className="font-bold text-3xl text-foreground tracking-tight">
					titan.tf
				</Text>
				<Text className="text-muted text-sm">
					Community servers, trading and more.
				</Text>
			</View>
			<View className="flex-row gap-2 px-4 pt-4">
				<Stat
					label="Online"
					value={count.data ? formatNumber(count.data.total) : "–"}
				/>
				<Stat
					label="In-game"
					value={count.data ? formatNumber(count.data.ingame) : "–"}
				/>
				<Stat
					label="Players"
					value={home.data ? formatCompact(home.data.stats.totalUsers) : "–"}
				/>
			</View>
			<View className="flex-row gap-2 px-4 pt-2">
				<Stat
					label="On the web"
					value={home.data ? formatNumber(home.data.online.count) : "–"}
				/>
				<Stat
					label="New today"
					value={home.data ? formatNumber(home.data.stats.newUsers.day) : "–"}
				/>
			</View>
			<View className="mt-4 border-border border-t">
				<LinkRow
					icon="checkmark-done-outline"
					label="Daily rewards & quests"
					onPress={() => router.push("/progress")}
				/>
				<LinkRow
					icon="calendar-outline"
					label="Events"
					onPress={() => router.push("/events")}
				/>
				<LinkRow
					icon="gift-outline"
					label="Giveaways & lottery"
					onPress={() => router.push("/giveaways")}
				/>
				<LinkRow
					icon="swap-horizontal-outline"
					label="Trade offers"
					onPress={() => router.push("/trades")}
				/>
				<LinkRow
					icon="trophy-outline"
					label="Leaderboards"
					onPress={() => router.push("/leaderboards")}
				/>
			</View>
			<SectionTitle>Activity</SectionTitle>
		</View>
	);

	return (
		<FlatList
			className="flex-1 bg-background"
			data={activities}
			keyExtractor={({ item }) => item.id}
			ListEmptyComponent={
				<StateView
					empty={{
						description: "Wins, drops and community moments will appear here.",
						icon: "pulse-outline",
						title: "No activity yet",
					}}
					error={home.error}
					loading={home.loading}
					onRetry={home.refresh}
				/>
			}
			ListHeaderComponent={header}
			refreshControl={
				<Refresh onRefresh={refresh} refreshing={home.refreshing} />
			}
			renderItem={({ item: row }) => (
				<ActivityRow item={row.item} text={row.text} />
			)}
		/>
	);
}
