import type { GiveawayRow } from "@hype/contracts/casino";
import { router } from "expo-router";
import { FlatList, Pressable, Text, View } from "react-native";

import { Avatar, LinkRow, Refresh, StateView } from "@/components/ui";
import { useApi } from "@/hooks/use-api";
import { useLiveRefresh } from "@/hooks/use-live";
import { formatCountdown, formatCredits, plural } from "@/lib/format";
import { paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

function GiveawayItem({ giveaway }: { giveaway: GiveawayRow }) {
	const entries =
		giveaway.maxEntries > 0
			? `${giveaway.entryCount}/${giveaway.maxEntries} entries`
			: plural(giveaway.entryCount, "entry", "entries");
	return (
		<Pressable
			accessibilityHint="Opens the giveaway"
			accessibilityLabel={`${giveaway.title}, worth ${formatCredits(giveaway.pot)}, ${entries}, ends in ${formatCountdown(giveaway.endsAt)}`}
			accessibilityRole="button"
			className="border-border flex-row items-center gap-3 border-b px-4 py-3 active:opacity-60"
			onPress={() =>
				router.push({
					params: { id: giveaway.id },
					pathname: "/giveaways/[id]",
				})
			}
		>
			<Avatar size={36} uri={giveaway.host?.avatar} />
			<View className="flex-1 gap-0.5">
				<Text className="text-foreground text-sm font-medium" numberOfLines={1}>
					{giveaway.title}
				</Text>
				<Text className="text-muted text-xs" numberOfLines={1}>
					{plural(giveaway.items.length, "item")} · {entries}
				</Text>
			</View>
			<View className="items-end">
				<Text className="text-foreground font-mono text-sm tabular-nums">
					{formatCredits(giveaway.pot)}
				</Text>
				<Text className="text-muted text-xs">
					{formatCountdown(giveaway.endsAt)}
				</Text>
			</View>
		</Pressable>
	);
}

export default function GiveawaysScreen() {
	const liveRefresh = useLiveRefresh(30_000);
	const list = useApi<{ items: GiveawayRow[] }>(
		paths.giveaways,
		undefined,
		liveRefresh
	);
	return (
		<FlatList
			className="bg-background flex-1"
			data={list.data?.items ?? []}
			keyExtractor={(item) => item.id}
			ListEmptyComponent={
				<StateView
					empty={{
						description: "Players host giveaways with their items on titan.tf.",
						icon: "gift-outline",
						title: "No active giveaways",
					}}
					error={list.error}
					loading={list.loading}
					onRetry={list.refresh}
				/>
			}
			ListHeaderComponent={
				<View className="border-border mt-2 border-t">
					<LinkRow
						icon="ticket-outline"
						label="Weekly lottery"
						onPress={() => router.push("/lottery")}
					/>
				</View>
			}
			refreshControl={
				<Refresh onRefresh={list.refresh} refreshing={list.refreshing} />
			}
			renderItem={({ item }) => <GiveawayItem giveaway={item} />}
		/>
	);
}
