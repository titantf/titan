import type { OfferBox, OfferCounts, TradeOffer } from "@hype/contracts/market";
import { useState } from "react";
import { FlatList, Text, View } from "react-native";

import { TradeRow } from "@/components/trade-row";
import {
	LoadMore,
	Refresh,
	Segmented,
	SignInPrompt,
	StateView,
} from "@/components/ui";
import { useApi, useInfiniteApi } from "@/hooks/use-api";
import { useUserId } from "@/hooks/use-me";
import { paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

const EMPTY: Record<OfferBox, { description: string; title: string }> = {
	history: {
		description: "Finished offers show up here.",
		title: "No past trades",
	},
	received: {
		description: "Offers other players send you show up here.",
		title: "No incoming offers",
	},
	sent: {
		description: "Send offers from a player's trade link on titan.tf.",
		title: "No outgoing offers",
	},
};

export default function TradesScreen() {
	const userId = useUserId();
	const [box, setBox] = useState<OfferBox>("received");
	const counts = useApi<OfferCounts>(userId ? paths.tradeCounts : null);
	const list = useInfiniteApi<TradeOffer>(userId ? paths.trades : null, {
		box,
	});

	if (!userId) {
		return <SignInPrompt message="Sign in to see your trade offers." />;
	}

	return (
		<FlatList
			className="flex-1 bg-background"
			data={list.items}
			keyExtractor={(item) => item.id}
			ListEmptyComponent={
				<StateView
					empty={{ ...EMPTY[box], icon: "swap-horizontal-outline" }}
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
				<View className="gap-2 px-4 pt-4 pb-3">
					<Segmented
						onChange={setBox}
						options={[
							{
								badge: counts.data?.received,
								label: "Incoming",
								value: "received",
							},
							{ badge: counts.data?.sent, label: "Outgoing", value: "sent" },
							{ label: "History", value: "history" },
						]}
						value={box}
					/>
					{box === "received" && (counts.data?.received ?? 0) > 0 ? (
						<Text className="text-muted text-xs">
							Open an offer to review and accept or decline it.
						</Text>
					) : null}
				</View>
			}
			onEndReached={list.loadMore}
			onEndReachedThreshold={0.4}
			refreshControl={
				<Refresh
					onRefresh={() => {
						list.refresh();
						counts.refresh();
					}}
					refreshing={list.refreshing}
				/>
			}
			renderItem={({ item }) => <TradeRow offer={item} />}
		/>
	);
}
