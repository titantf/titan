import type { Listing, RemoveListingResult } from "@hype/contracts/market";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { FlatList, Text, View } from "react-native";

import {
	ItemThumb,
	LoadMore,
	Refresh,
	SignInPrompt,
	StateView,
} from "@/components/ui";
import { rollback, snapshot } from "@/hooks/optimistic";
import { useInfiniteApi } from "@/hooks/use-api";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useUserId } from "@/hooks/use-me";
import type { InfiniteData, ItemsPage } from "@/lib/cache";
import { mapInfiniteItems } from "@/lib/cache";
import { showAlert } from "@/lib/dialog";
import { formatCredits, timeAgo } from "@/lib/format";
import { keys, paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

function useRemoveListing() {
	const queryClient = useQueryClient();
	return useApiMutation<
		Listing,
		RemoveListingResult,
		Awaited<ReturnType<typeof snapshot>>
	>({
		invalidate: () => [
			keys.myListings(),
			keys.listings(),
			keys.inventory(),
			keys.marketInventory(),
		],
		onError: (_error, _listing, saved) => rollback(queryClient, saved),
		onMutate: async (listing) => {
			const saved = await snapshot(queryClient, [keys.myListings()]);
			queryClient.setQueryData<InfiniteData<ItemsPage<Listing>>>(
				keys.myListings(),
				(data) =>
					mapInfiniteItems(data, (l) => (l.id === listing.id ? null : l))
			);
			return saved;
		},
		request: (listing) => ({
			method: "DELETE",
			path: paths.listing(listing.id),
		}),
		successMessage: (result) => result.label || "Listing removed",
	});
}

export default function MyListingsScreen() {
	const userId = useUserId();
	const list = useInfiniteApi<Listing>(userId ? paths.myListings : null);
	const remove = useRemoveListing();

	if (!userId) {
		return <SignInPrompt message="Sign in to manage your listings." />;
	}

	return (
		<FlatList
			className="bg-background flex-1"
			data={list.items}
			keyExtractor={(item) => item.id}
			ListEmptyComponent={
				<StateView
					empty={{
						description: "List an item from your inventory to sell it.",
						icon: "pricetag-outline",
						title: "You are not selling anything",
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
				<View className="px-4 pt-4 pb-2">
					<Button onPress={() => router.push("/market/sell")} size="sm">
						<Button.Label>Sell an item</Button.Label>
					</Button>
				</View>
			}
			onEndReached={list.loadMore}
			refreshControl={
				<Refresh onRefresh={list.refresh} refreshing={list.refreshing} />
			}
			renderItem={({ item: listing }) => (
				<View className="border-border flex-row items-center gap-3 border-b px-4 py-3">
					<ItemThumb uri={listing.item?.image} />
					<View className="flex-1">
						<Text
							className="text-foreground text-sm font-medium"
							numberOfLines={1}
						>
							{listing.item?.name ?? "Unknown item"}
						</Text>
						<Text className="text-muted text-xs">
							{formatCredits(listing.price)} · listed{" "}
							{timeAgo(listing.createdAt)}
						</Text>
					</View>
					<Button
						accessibilityLabel={`Remove listing of ${listing.item?.name ?? "item"}`}
						onPress={() =>
							showAlert(
								"Remove listing",
								"The item goes back to your inventory.",
								[
									{ style: "cancel", text: "Keep" },
									{
										onPress: () => remove.mutate(listing),
										style: "destructive",
										text: "Remove",
									},
								]
							)
						}
						size="sm"
						variant="secondary"
					>
						<Button.Label>Remove</Button.Label>
					</Button>
				</View>
			)}
		/>
	);
}
