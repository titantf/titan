import type { Listing, RemoveListingResult } from "@hype/contracts/market";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "heroui-native/button";
import { FlatList, Text, View } from "react-native";

import { CurrencyAmount } from "@/components/currency-amount";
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
import { useNow } from "@/hooks/use-now";
import {
	type InfiniteData,
	type ItemsPage,
	mapInfiniteItems,
} from "@/lib/cache";
import { showAlert } from "@/lib/dialog";
import { timeAgo } from "@/lib/format";
import { copyMarks, copyName } from "@/lib/item-copy";
import { wantsLine } from "@/lib/listings";
import { openScreen } from "@/lib/navigate";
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
			keys.browse(),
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

/** What the player sells, for how much or for which items, and since when. */
function MyListing({
	listing,
	name,
	now,
}: {
	listing: Listing;
	name: string;
	now: number;
}) {
	const { forItems, item, price, stopped } = listing;
	const notes = [
		...(item ? copyMarks(item) : []),
		wantsLine(listing),
		stopped,
	].filter((note): note is string => Boolean(note));
	return (
		<View className="flex-1">
			<Text className="font-medium text-foreground text-sm" numberOfLines={1}>
				{name}
			</Text>
			<View className="flex-row items-center gap-1">
				{forItems ? (
					<Text className="text-muted text-xs">
						{price > 0 ? "Items +" : "For items"}
					</Text>
				) : null}
				{forItems && price <= 0 ? null : (
					<CurrencyAmount amount={price} currency="credits" />
				)}
				<Text className="shrink text-muted text-xs" numberOfLines={1}>
					· listed {timeAgo(listing.createdAt, now)}
				</Text>
			</View>
			{notes.map((note) => (
				<Text className="text-muted text-xs" key={note}>
					{note}
				</Text>
			))}
		</View>
	);
}

export default function MyListingsScreen() {
	const userId = useUserId();
	const list = useInfiniteApi<Listing>(userId ? paths.myListings : null);
	const remove = useRemoveListing();
	const now = useNow();

	if (!userId) {
		return <SignInPrompt message="Sign in to manage your listings." />;
	}

	return (
		<FlatList
			className="flex-1 bg-background"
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
					<Button onPress={() => openScreen("/market/sell")} size="sm">
						<Button.Label>Sell an item</Button.Label>
					</Button>
				</View>
			}
			onEndReached={list.loadMore}
			refreshControl={
				<Refresh onRefresh={list.refresh} refreshing={list.refreshing} />
			}
			renderItem={({ item: listing }) => {
				const name = listing.item ? copyName(listing.item) : "Unknown item";
				return (
					<View className="flex-row items-center gap-3 border-border border-b px-4 py-3">
						<ItemThumb item={listing.item} />
						<MyListing listing={listing} name={name} now={now} />
						<Button
							accessibilityLabel={`Remove listing of ${name}`}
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
				);
			}}
		/>
	);
}
