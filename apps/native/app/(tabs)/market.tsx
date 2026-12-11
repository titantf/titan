import type { Items, ListingGroup } from "@hype/contracts/market";
import { router } from "expo-router";
import { Button, Input } from "heroui-native";
import { useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";

import { ItemThumb, Refresh, StateView } from "@/components/ui";
import { useApi } from "@/hooks/use-api";
import { useUserId } from "@/hooks/use-me";
import { formatCredits } from "@/lib/format";
import { paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

function ListingRow({ group }: { group: ListingGroup }) {
	return (
		<Pressable
			accessibilityHint="Shows every listing of this item"
			accessibilityLabel={`${group.item.name}, from ${formatCredits(group.minPrice)}, ${group.count} listings`}
			accessibilityRole="button"
			className="flex-row items-center gap-3 border-border border-b px-4 py-3 active:opacity-60"
			onPress={() =>
				router.push({
					params: { ref: group.item.id },
					pathname: "/market/item/[ref]",
				})
			}
		>
			<ItemThumb uri={group.item.image} />
			<View className="flex-1">
				<Text className="font-medium text-foreground text-sm" numberOfLines={1}>
					{group.item.name}
				</Text>
				<Text className="text-muted text-xs" numberOfLines={1}>
					{group.item.quality} · {group.item.type}
				</Text>
			</View>
			<View className="items-end">
				<Text className="font-mono text-foreground text-sm tabular-nums">
					{formatCredits(group.minPrice)}
				</Text>
				<Text className="text-muted text-xs">
					{group.count} {group.count === 1 ? "listing" : "listings"}
				</Text>
			</View>
		</Pressable>
	);
}

export default function MarketScreen() {
	const userId = useUserId();
	const [search, setSearch] = useState("");
	const listings = useApi<Items<ListingGroup>>(paths.listings);
	const needle = search.trim().toLowerCase();
	const items = (listings.data?.items ?? []).filter(
		(group) => !needle || group.item.name.toLowerCase().includes(needle)
	);

	return (
		<FlatList
			className="flex-1 bg-background"
			data={items}
			keyboardShouldPersistTaps="handled"
			keyExtractor={(item) => item.item.id}
			ListEmptyComponent={
				<StateView
					empty={
						needle
							? { icon: "search-outline", title: `No listings for "${search}"` }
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
						clearButtonMode="while-editing"
						onChangeText={setSearch}
						placeholder="Search items"
						returnKeyType="search"
						value={search}
					/>
					<Text className="text-muted text-xs">
						Marketplace: lowest price per item
					</Text>
				</View>
			}
			refreshControl={
				<Refresh
					onRefresh={listings.refresh}
					refreshing={listings.refreshing}
				/>
			}
			renderItem={({ item }) => <ListingRow group={item} />}
		/>
	);
}
