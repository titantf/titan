import { itemTypeName } from "@hype/contracts/item-type-names";
import type {
	BuyListingResult,
	ItemListings,
	Listing,
} from "@hype/contracts/market";
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native/button";
import { FlatList, Text, View } from "react-native";

import { CurrencyAmount } from "@/components/currency-amount";
import {
	Avatar,
	ItemThumb,
	LoadMore,
	Refresh,
	SectionTitle,
	StateView,
} from "@/components/ui";
import { rollback, snapshot } from "@/hooks/optimistic";
import { useApi, useInfiniteApi, usePullToRefresh } from "@/hooks/use-api";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useMe } from "@/hooks/use-me";
import { useNow } from "@/hooks/use-now";
import {
	type InfiniteData,
	type ItemsPage,
	mapInfiniteItems,
} from "@/lib/cache";
import { showAlert } from "@/lib/dialog";
import {
	formatCredits,
	formatCreditsFull,
	htmlToText,
	timeAgo,
} from "@/lib/format";
import { copyMarks, copyName } from "@/lib/item-copy";
import { forItemsNote } from "@/lib/listings";
import { openScreen, openTarget } from "@/lib/navigate";
import { keys, paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

/** The item, and its sellers page by page: one item can have many. */
function useItemListings(ref: string | undefined) {
	// One listing is enough here: this read is for the item itself.
	const page = useApi<ItemListings>(ref ? paths.itemListings(ref) : null, {
		limit: 1,
	});
	const sellers = useInfiniteApi<Listing>(ref ? paths.itemSellers(ref) : null, {
		limit: 50,
	});
	// Only counted: the app cannot offer items for them.
	const forItems = useInfiniteApi<Listing>(
		ref ? paths.itemSellers(ref) : null,
		{ kind: "items", limit: 50 }
	);
	const pull = usePullToRefresh(
		page.refresh,
		sellers.refresh,
		forItems.refresh
	);
	return {
		error: page.error ?? sellers.error ?? forItems.error,
		forItems,
		item: page.data?.item,
		loading: page.loading || sellers.loading || forItems.loading,
		pull,
		sellers,
		stopped: page.data?.stopped,
	};
}

function useBuyListing(ref: string) {
	const queryClient = useQueryClient();
	return useApiMutation<
		Listing,
		BuyListingResult,
		Awaited<ReturnType<typeof snapshot>>
	>({
		invalidate: () => [
			keys.itemListings(ref),
			keys.itemSellers(ref),
			keys.browse(),
			keys.me(),
			keys.inventory(),
			keys.marketInventory(),
		],
		onError: (_error, _listing, saved) => rollback(queryClient, saved),
		onMutate: async (listing) => {
			const saved = await snapshot(queryClient, [keys.itemSellers(ref)]);
			queryClient.setQueriesData<InfiniteData<ItemsPage<Listing>>>(
				{ queryKey: keys.itemSellers(ref) },
				(data) =>
					mapInfiniteItems(data, (l) => (l.id === listing.id ? null : l))
			);
			return saved;
		},
		once: true,
		request: (listing) => {
			const path = paths.listingBuy(listing.id);
			// The wear on this page: a weapon that lost much since is not sold.
			const wear = listing.item?.wear?.percent;
			return {
				method: "POST",
				path: wear === undefined ? path : `${path}?wear=${wear}`,
			};
		},
		successMessage: (result) => result.label || "Purchased",
	});
}

/** The sellers who ask for items: this page has only the ones for credits. */
function ForItems({
	count,
	itemId,
	more,
}: {
	count: number;
	itemId: string;
	more: boolean;
}) {
	const note = forItemsNote(count, more);
	return note ? (
		<View className="gap-2 px-4 pb-3">
			<Text className="text-muted text-sm">{note}</Text>
			<Button
				accessibilityHint="Opens in the browser"
				onPress={() => openTarget({ path: `/market/${itemId}`, type: "web" })}
				size="sm"
				variant="secondary"
			>
				<Button.Label>See them on the website</Button.Label>
			</Button>
		</View>
	) : null;
}

/** What sets a listed copy apart from the plain item of this page. */
function copyLines({ item }: Listing): string[] {
	if (!item) {
		return [];
	}
	const name = copyName(item);
	return name === item.name ? copyMarks(item) : [name, ...copyMarks(item)];
}

export default function ItemListingsScreen() {
	const { ref } = useLocalSearchParams<{ ref: string }>();
	const me = useMe();
	const now = useNow();
	const { error, forItems, item, loading, pull, sellers, stopped } =
		useItemListings(ref);
	const buy = useBuyListing(ref ?? "");
	const balance = me.data?.balances.credits;

	const confirmBuy = (listing: Listing) => {
		const copy = listing.item ?? item;
		const name = copy ? copyName(copy) : "this item";
		if (balance !== undefined && balance < listing.price) {
			showAlert(
				"Not enough credits",
				`${name} costs ${formatCreditsFull(listing.price)} credits; you have ${formatCreditsFull(balance)} credits.`
			);
			return;
		}
		showAlert(
			"Buy item",
			`Buy ${name} from ${listing.seller.name} for ${formatCreditsFull(listing.price)} credits?${
				balance === undefined
					? ""
					: `\n\nBalance after: ${formatCreditsFull(balance - listing.price)} credits`
			}`,
			[
				{ style: "cancel", text: "Cancel" },
				{ onPress: () => buy.mutate(listing), text: "Buy" },
			]
		);
	};

	const canSignIn =
		!(me.signedIn || me.sessionPending || stopped) && sellers.items.length > 0;
	return (
		<FlatList
			className="flex-1 bg-background"
			data={sellers.items}
			keyExtractor={(listing) => listing.id}
			ListEmptyComponent={
				<StateView
					empty={{
						icon: "pricetags-outline",
						title:
							forItems.items.length > 0
								? "Nobody sells this for credits"
								: "No active listings",
					}}
					error={error}
					loading={loading}
					onRetry={pull.refresh}
				/>
			}
			ListFooterComponent={
				<LoadMore
					hasMore={sellers.hasMore}
					loading={sellers.fetchingMore}
					onPress={sellers.loadMore}
				/>
			}
			ListHeaderComponent={
				item ? (
					<View>
						<Stack.Screen options={{ title: item.name }} />
						<View className="flex-row gap-4 px-4 pt-5">
							<ItemThumb item={item} size={72} />
							<View className="flex-1 gap-1">
								<Text className="font-semibold text-foreground text-lg">
									{item.name}
								</Text>
								<Text className="text-muted text-xs">
									{item.quality} · {itemTypeName(item.type)}
								</Text>
								{item.price > 0 ? (
									<View className="flex-row items-center gap-1">
										<Text className="text-muted text-xs">Shop price</Text>
										<CurrencyAmount amount={item.price} currency="credits" />
									</View>
								) : null}
							</View>
						</View>
						{item.description ? (
							<Text className="px-4 pt-3 text-muted text-sm">
								{htmlToText(item.description)}
							</Text>
						) : null}
						<SectionTitle>Listings · cheapest first</SectionTitle>
						{stopped ? (
							<Text className="px-4 pb-2 text-muted text-sm">{stopped}</Text>
						) : null}
						<ForItems
							count={forItems.items.length}
							itemId={item.id}
							more={forItems.hasMore}
						/>
						{canSignIn ? (
							<View className="px-4 pb-3">
								<Button
									onPress={() => openScreen("/me")}
									size="sm"
									variant="secondary"
								>
									<Button.Label>Sign in to buy</Button.Label>
								</Button>
							</View>
						) : null}
					</View>
				) : null
			}
			onEndReached={sellers.loadMore}
			onEndReachedThreshold={0.5}
			refreshControl={
				<Refresh onRefresh={pull.refresh} refreshing={pull.refreshing} />
			}
			renderItem={({ item: listing }) => {
				const own = listing.seller.userId === me.data?.user.id;
				return (
					<View className="flex-row items-center gap-3 border-border border-b px-4 py-3">
						<Avatar size={32} uri={listing.seller.avatar} />
						<View className="flex-1">
							<Text className="text-foreground text-sm" numberOfLines={1}>
								{listing.seller.name}
								{own ? " (you)" : ""}
							</Text>
							<Text className="text-muted text-xs">
								Listed {timeAgo(listing.createdAt, now)}
							</Text>
							{copyLines(listing).map((line) => (
								<Text className="text-foreground text-xs" key={line}>
									{line}
								</Text>
							))}
						</View>
						{listing.stopped ? null : (
							<CurrencyAmount
								amount={listing.price}
								className="text-foreground text-sm"
								currency="credits"
							/>
						)}
						{me.signedIn && !own && !listing.stopped ? (
							<Button
								accessibilityLabel={`Buy for ${formatCredits(listing.price)} credits from ${listing.seller.name}`}
								isDisabled={buy.isPending}
								onPress={() => confirmBuy(listing)}
								size="sm"
							>
								<Button.Label>Buy</Button.Label>
							</Button>
						) : null}
					</View>
				);
			}}
		/>
	);
}
