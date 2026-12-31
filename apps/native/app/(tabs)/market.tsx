import { itemTypeName } from "@hype/contracts/item-type-names";
import type { BrowseGroup, BrowsePage } from "@hype/contracts/market-browse";
import {
	BROWSE_MAX_LIMIT,
	BROWSE_SEARCH_MAX,
} from "@hype/contracts/market-browse-limits";
import { router, useIsFocused } from "expo-router";
import { Button } from "heroui-native/button";
import { Input } from "heroui-native/input";
import { useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";

import { CurrencyAmount } from "@/components/currency-amount";
import { ItemThumb, LoadMore, Refresh, StateView } from "@/components/ui";
import { useInfiniteApi } from "@/hooks/use-api";
import { useUserId } from "@/hooks/use-me";
import { nextPageNumber } from "@/lib/cache";
import { formatCredits } from "@/lib/format";
import { paths } from "@/lib/query-keys";
import { debounce } from "@/lib/serial";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

/** The search waits this long after the last letter. */
const SEARCH_DELAY_MS = 300;

function ListingRow({ group }: { group: BrowseGroup }) {
	// Null: every seller asks for other items instead of credits.
	const price = group.minPrice;
	const count = `${group.count} ${group.count === 1 ? "listing" : "listings"}`;
	return (
		<Pressable
			accessibilityHint="Shows every listing of this item"
			accessibilityLabel={`${group.item.name}, ${price === null ? "for items" : `from ${formatCredits(price)} credits`}, ${count}`}
			accessibilityRole="button"
			className="flex-row items-center gap-3 border-border border-b px-4 py-3 active:opacity-60"
			onPress={() =>
				router.push({
					params: {
						// The next page can only show sellers who ask for credits.
						forItems: String(group.forItemsCount),
						ref: group.item.id,
					},
					pathname: "/market/item/[ref]",
				})
			}
		>
			<ItemThumb item={group.item} />
			<View className="flex-1">
				<Text className="font-medium text-foreground text-sm" numberOfLines={1}>
					{group.item.name}
				</Text>
				<Text className="text-muted text-xs" numberOfLines={1}>
					{group.item.quality} · {itemTypeName(group.item.type)}
				</Text>
			</View>
			<View className="items-end">
				{price === null ? (
					<Text className="text-foreground text-sm">For items</Text>
				) : (
					<CurrencyAmount
						amount={price}
						className="text-foreground text-sm"
						currency="credits"
					/>
				)}
				<Text className="text-muted text-xs">{count}</Text>
			</View>
		</Pressable>
	);
}

export default function MarketScreen() {
	const userId = useUserId();
	const [search, setSearch] = useState("");
	// The server searches: the phone holds only the pages it has loaded.
	const [query, setQuery] = useState("");
	const [sendSoon] = useState(() => debounce(setQuery, SEARCH_DELAY_MS));
	const listings = useInfiniteApi<BrowseGroup, BrowsePage>(
		paths.browse,
		{ limit: BROWSE_MAX_LIMIT, q: query || undefined, sort: "count" },
		{ nextPage: nextPageNumber, subscribed: useIsFocused() }
	);
	const onSearch = (text: string) => {
		setSearch(text);
		const needle = text.trim();
		sendSoon(needle);
		if (!needle) {
			sendSoon.flush();
		}
	};

	return (
		<FlatList
			className="flex-1 bg-background"
			data={listings.items}
			keyboardShouldPersistTaps="handled"
			keyExtractor={(item) => item.item.id}
			ListEmptyComponent={
				<StateView
					empty={
						query
							? { icon: "search-outline", title: `No listings for "${query}"` }
							: {
									description: "Nobody is selling anything right now.",
									icon: "pricetags-outline",
									title: "No listings",
								}
					}
					error={listings.error}
					loading={listings.loading}
					onRetry={listings.refresh}
				/>
			}
			ListFooterComponent={
				<LoadMore
					hasMore={listings.hasMore}
					loading={listings.fetchingMore}
					onPress={listings.loadMore}
				/>
			}
			ListHeaderComponent={
				<View className="gap-3 px-4 pt-4 pb-2">
					{userId ? (
						<View className="flex-row gap-2">
							<Button
								className="flex-1"
								onPress={() => router.push("/market/sell")}
								size="sm"
							>
								<Button.Label>Sell an item</Button.Label>
							</Button>
							<Button
								className="flex-1"
								onPress={() => router.push("/market/mine")}
								size="sm"
								variant="secondary"
							>
								<Button.Label>My listings</Button.Label>
							</Button>
						</View>
					) : null}
					<Input
						accessibilityLabel="Search the market"
						autoCapitalize="none"
						autoCorrect={false}
						className="android:[elevation:0]"
						clearButtonMode="while-editing"
						maxLength={BROWSE_SEARCH_MAX}
						onChangeText={onSearch}
						onSubmitEditing={sendSoon.flush}
						placeholder="Search items"
						returnKeyType="search"
						value={search}
					/>
					{listings.items.length > 0 ? (
						<Text className="text-muted text-xs">Lowest price per item</Text>
					) : null}
				</View>
			}
			onEndReached={listings.loadMore}
			onEndReachedThreshold={0.5}
			refreshControl={
				<Refresh
					onRefresh={listings.refresh}
					refreshing={listings.refreshing}
				/>
			}
			renderItem={({ item }) => <ListingRow group={item} />}
			// Rows kept ready, in screens: five above and five below, not ten. The
			// list has hundreds of rows, and each one costs memory (#1459).
			windowSize={11}
		/>
	);
}
