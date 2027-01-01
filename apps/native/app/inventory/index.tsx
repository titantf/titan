import Ionicons from "@expo/vector-icons/Ionicons";
import type { InventoryPage, InventoryRow } from "@hype/contracts/inventory";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native/button";
import { useThemeColor } from "heroui-native/hooks";
import { Input } from "heroui-native/input";
import { useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";

import { CurrencyAmount } from "@/components/currency-amount";
import {
	ItemThumb,
	LoadMore,
	Refresh,
	SignInPrompt,
	StateView,
} from "@/components/ui";
import { useInfiniteApi } from "@/hooks/use-api";
import { useFavouriteItem } from "@/hooks/use-inventory-actions";
import { useUserId } from "@/hooks/use-me";
import { nextPageNumber } from "@/lib/cache";
import { formatNumber } from "@/lib/format";
import { inventoryCountsLabel } from "@/lib/inventory";
import { copyName } from "@/lib/item-copy";
import { openScreen } from "@/lib/navigate";
import { paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

/** `order` of the API (INVENTORY_ORDERS): the default is A to Z. */
const NEWEST_FIRST = 3;

function ItemRow({
	item,
	onFavourite,
}: {
	item: InventoryRow;
	onFavourite: () => void;
}) {
	const foreground = useThemeColor("foreground");
	const muted = useThemeColor("muted");
	const name = copyName(item);
	return (
		<View className="flex-row items-center border-border border-b">
			<Pressable
				accessibilityHint="Shows actions for this item"
				accessibilityLabel={`${name}, ${item.quality}${item.count > 1 ? `, ${item.count} copies` : ""}`}
				accessibilityRole="button"
				className="flex-1 flex-row items-center gap-3 py-3 pl-4 active:opacity-60"
				onPress={() =>
					openScreen({ params: { id: item.id }, pathname: "/inventory/[id]" })
				}
			>
				<ItemThumb item={item} />
				<View className="flex-1">
					<Text
						className="font-medium text-foreground text-sm"
						numberOfLines={1}
					>
						{name}
					</Text>
					<Text className="text-muted text-xs" numberOfLines={1}>
						{item.quality} · {itemTypeName(item.type)}
					</Text>
				</View>
				<View className="items-end">
					{item.count > 1 ? (
						<Text className="text-foreground text-sm tabular-nums">
							×{item.count}
						</Text>
					) : null}
					{item.price > 0 ? (
						<CurrencyAmount amount={item.price} currency="credits" />
					) : null}
				</View>
			</Pressable>
			<Pressable
				accessibilityLabel={
					item.favourite ? "Remove from favourites" : "Add to favourites"
				}
				accessibilityRole="button"
				accessibilityState={{ selected: item.favourite }}
				className="px-4 py-3 active:opacity-60"
				hitSlop={8}
				onPress={onFavourite}
			>
				<Ionicons
					color={item.favourite ? foreground : muted}
					name={item.favourite ? "star" : "star-outline"}
					size={20}
				/>
			</Pressable>
		</View>
	);
}

export default function InventoryScreen() {
	const userId = useUserId();
	// `new=1`: only what was not looked at yet, the newest first.
	const fresh = useLocalSearchParams<{ new?: string }>().new === "1";
	const [search, setSearch] = useState("");
	const [submitted, setSubmitted] = useState("");
	// Pages of 100 stacks (offset pages), loaded as the list scrolls.
	const inventory = useInfiniteApi<InventoryRow, InventoryPage>(
		userId ? paths.inventory : null,
		{
			limit: 100,
			mode: "inspect",
			order: fresh ? NEWEST_FIRST : undefined,
			search: submitted || undefined,
			unseen: fresh ? 1 : undefined,
		},
		{ nextPage: nextPageNumber }
	);
	const first = inventory.firstPage;
	const favourite = useFavouriteItem();

	if (!userId) {
		return <SignInPrompt message="Sign in to see your inventory." />;
	}

	return (
		<FlatList
			className="flex-1 bg-background"
			data={inventory.items}
			keyboardShouldPersistTaps="handled"
			keyExtractor={(item) => item.id}
			ListEmptyComponent={
				<StateView
					empty={
						submitted
							? {
									icon: "search-outline",
									title: `Nothing matches "${submitted}"`,
								}
							: {
									icon: "cube-outline",
									title: fresh ? "Nothing new" : "Your inventory is empty",
								}
					}
					error={inventory.error}
					loading={inventory.loading}
					onRetry={inventory.refresh}
				/>
			}
			ListFooterComponent={
				<LoadMore
					hasMore={inventory.hasMore}
					loading={inventory.fetchingMore}
					onPress={inventory.loadMore}
				/>
			}
			ListHeaderComponent={
				<View className="gap-2 px-4 pt-4 pb-2">
					<Input
						accessibilityLabel="Search your inventory"
						autoCapitalize="none"
						autoCorrect={false}
						className="android:[elevation:0]"
						clearButtonMode="while-editing"
						onChangeText={(text) => {
							setSearch(text);
							if (!text) {
								setSubmitted("");
							}
						}}
						onSubmitEditing={() => setSubmitted(search.trim())}
						placeholder="Search items"
						returnKeyType="search"
						value={search}
					/>
					{fresh ? (
						<View className="flex-row items-center justify-between gap-3">
							<Text className="shrink text-foreground text-sm">
								New items only
							</Text>
							<Button
								onPress={() => router.setParams({ new: undefined })}
								size="sm"
								variant="secondary"
							>
								<Button.Label>Show all</Button.Label>
							</Button>
						</View>
					) : null}
					{first ? (
						<Text className="text-muted text-xs">
							{inventoryCountsLabel(first.summary, formatNumber)}
						</Text>
					) : null}
				</View>
			}
			onEndReached={inventory.loadMore}
			onEndReachedThreshold={0.5}
			refreshControl={
				<Refresh
					onRefresh={inventory.refresh}
					refreshing={inventory.refreshing}
				/>
			}
			renderItem={({ item }) => (
				<ItemRow
					item={item}
					onFavourite={() =>
						favourite.mutate({ favourite: !item.favourite, id: item.id })
					}
				/>
			)}
		/>
	);
}
