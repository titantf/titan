import { Ionicons } from "@expo/vector-icons";
import type { InventoryPage, InventoryRow } from "@hype/contracts/inventory";
import { router } from "expo-router";
import { Input, useThemeColor } from "heroui-native";
import { useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";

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
import { formatCredits, formatNumber } from "@/lib/format";
import { inventoryCountsLabel } from "@/lib/inventory";
import { paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

function ItemRow({
	item,
	onFavourite,
}: {
	item: InventoryRow;
	onFavourite: () => void;
}) {
	const foreground = useThemeColor("foreground");
	const muted = useThemeColor("muted");
	return (
		<View className="flex-row items-center border-border border-b">
			<Pressable
				accessibilityHint="Shows actions for this item"
				accessibilityLabel={`${item.name}, ${item.quality}${item.count > 1 ? `, ${item.count} copies` : ""}`}
				accessibilityRole="button"
				className="flex-1 flex-row items-center gap-3 py-3 pl-4 active:opacity-60"
				onPress={() =>
					router.push({ params: { id: item.id }, pathname: "/inventory/[id]" })
				}
			>
				<ItemThumb uri={item.image} />
				<View className="flex-1">
					<Text
						className="font-medium text-foreground text-sm"
						numberOfLines={1}
					>
						{item.name}
					</Text>
					<Text className="text-muted text-xs" numberOfLines={1}>
						{item.quality} · {item.type}
					</Text>
				</View>
				<View className="items-end">
					{item.count > 1 ? (
						<Text className="font-mono text-foreground text-sm">
							×{item.count}
						</Text>
					) : null}
					{item.price > 0 ? (
						<Text className="text-muted text-xs">
							{formatCredits(item.price)}
						</Text>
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
	const [search, setSearch] = useState("");
	const [submitted, setSubmitted] = useState("");
	// Pages of 100 stacks (offset pages), loaded as the list scrolls.
	const inventory = useInfiniteApi<InventoryRow, InventoryPage>(
		userId ? paths.inventory : null,
		{ limit: 100, mode: "inspect", search: submitted || undefined },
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
							: { icon: "cube-outline", title: "Your inventory is empty" }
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
					{first ? (
						<Text className="text-muted text-xs">
							{inventoryCountsLabel(
								first.summary,
								first.owner.maxSlots,
								formatNumber
							)}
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
