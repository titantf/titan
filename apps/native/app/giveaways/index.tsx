import type { GiveawayRow } from "@hype/contracts/casino";
import { FlatList, Pressable, Text, View } from "react-native";

import { CurrencyAmount } from "@/components/currency-amount";
import { Avatar, LinkRow, Refresh, StateView } from "@/components/ui";
import { useApi } from "@/hooks/use-api";
import { useLiveRefresh } from "@/hooks/use-live";
import { useNow } from "@/hooks/use-now";
import { formatCountdown, formatCredits, plural } from "@/lib/format";
import { openScreen } from "@/lib/navigate";
import { paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

function GiveawayItem({ giveaway }: { giveaway: GiveawayRow }) {
	const now = useNow();
	const entries =
		giveaway.maxEntries > 0
			? `${giveaway.entryCount}/${giveaway.maxEntries} entries`
			: plural(giveaway.entryCount, "entry", "entries");
	return (
		<Pressable
			accessibilityHint="Opens the giveaway"
			accessibilityLabel={`${giveaway.title}${giveaway.guild ? ", guild only" : ""}, worth ${formatCredits(giveaway.pot)} credits, ${entries}, ends in ${formatCountdown(giveaway.endsAt, now)}`}
			accessibilityRole="button"
			className="flex-row items-center gap-3 border-border border-b px-4 py-3 active:opacity-60"
			onPress={() =>
				openScreen({
					params: { id: giveaway.id },
					pathname: "/giveaways/[id]",
				})
			}
		>
			<Avatar size={36} uri={giveaway.host?.avatar} />
			<View className="flex-1 gap-0.5">
				<Text className="font-medium text-foreground text-sm" numberOfLines={1}>
					{giveaway.title}
				</Text>
				<Text className="text-muted text-xs" numberOfLines={1}>
					{giveaway.guild ? "Guild only · " : ""}
					{plural(giveaway.items.length, "item")} · {entries}
				</Text>
			</View>
			<View className="items-end">
				<CurrencyAmount
					amount={giveaway.pot}
					className="text-foreground text-sm"
					currency="credits"
				/>
				<Text className="text-muted text-xs">
					{formatCountdown(giveaway.endsAt, now)}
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
			className="flex-1 bg-background"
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
				<View className="mt-2 border-border border-t">
					<LinkRow
						icon="ticket-outline"
						label="Lottery"
						onPress={() => openScreen("/lottery")}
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
