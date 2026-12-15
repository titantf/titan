import type {
	BuyListingResult,
	ItemListings,
	Listing,
} from "@hype/contracts/market";
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { FlatList, Text, View } from "react-native";

import {
	Avatar,
	ItemThumb,
	Refresh,
	SectionTitle,
	StateView,
} from "@/components/ui";
import { rollback, snapshot } from "@/hooks/optimistic";
import { useApi } from "@/hooks/use-api";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useMe } from "@/hooks/use-me";
import { showAlert } from "@/lib/dialog";
import {
	formatCredits,
	formatCreditsFull,
	htmlToText,
	timeAgo,
} from "@/lib/format";
import { keys, paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

function useBuyListing(ref: string) {
	const queryClient = useQueryClient();
	return useApiMutation<
		Listing,
		BuyListingResult,
		Awaited<ReturnType<typeof snapshot>>
	>({
		invalidate: () => [
			keys.itemListings(ref),
			keys.listings(),
			keys.me(),
			keys.inventory(),
			keys.marketInventory(),
		],
		onError: (_error, _listing, saved) => rollback(queryClient, saved),
		onMutate: async (listing) => {
			const saved = await snapshot(queryClient, [keys.itemListings(ref)]);
			queryClient.setQueriesData<ItemListings>(
				{ queryKey: keys.itemListings(ref) },
				(data) =>
					data
						? {
								...data,
								listings: data.listings.filter((l) => l.id !== listing.id),
							}
						: data
			);
			return saved;
		},
		request: (listing) => ({
			method: "POST",
			path: paths.listingBuy(listing.id),
		}),
		successMessage: (result) => result.label || "Purchased",
	});
}

export default function ItemListingsScreen() {
	const { ref } = useLocalSearchParams<{ ref: string }>();
	const me = useMe();
	const page = useApi<ItemListings>(ref ? paths.itemListings(ref) : null, {
		limit: 50,
	});
	const buy = useBuyListing(ref ?? "");
	const balance = me.data?.balances.credits;

	const confirmBuy = (listing: Listing) => {
		const name = listing.item?.name ?? page.data?.item.name ?? "this item";
		if (balance !== undefined && balance < listing.price) {
			showAlert(
				"Not enough credits",
				`${name} costs ${formatCreditsFull(listing.price)}; you have ${formatCreditsFull(balance)}.`
			);
			return;
		}
		showAlert(
			"Buy item",
			`Buy ${name} from ${listing.seller.name} for ${formatCreditsFull(listing.price)}?${
				balance === undefined
					? ""
					: `\n\nBalance after: ${formatCreditsFull(balance - listing.price)}`
			}`,
			[
				{ style: "cancel", text: "Cancel" },
				{ onPress: () => buy.mutate(listing), text: "Buy" },
			]
		);
	};

	const item = page.data?.item;
	return (
		<FlatList
			className="flex-1 bg-background"
			data={page.data?.listings ?? []}
			keyExtractor={(listing) => listing.id}
			ListEmptyComponent={
				<StateView
					empty={{ icon: "pricetags-outline", title: "No active listings" }}
					error={page.error}
					loading={page.loading}
					onRetry={page.refresh}
				/>
			}
			ListHeaderComponent={
				item ? (
					<View>
						<Stack.Screen options={{ title: item.name }} />
						<View className="flex-row gap-4 px-4 pt-5">
							<ItemThumb size={72} uri={item.image} />
							<View className="flex-1 gap-1">
								<Text className="font-semibold text-foreground text-lg">
									{item.name}
								</Text>
								<Text className="text-muted text-xs">
									{item.quality} · {item.type}
								</Text>
								{item.price > 0 ? (
									<Text className="text-muted text-xs">
										Shop price {formatCredits(item.price)}
									</Text>
								) : null}
							</View>
						</View>
						{item.description ? (
							<Text className="px-4 pt-3 text-muted text-sm">
								{htmlToText(item.description)}
							</Text>
						) : null}
						<SectionTitle>Listings · cheapest first</SectionTitle>
					</View>
				) : null
			}
			refreshControl={
				<Refresh onRefresh={page.refresh} refreshing={page.refreshing} />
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
								Listed {timeAgo(listing.createdAt)}
							</Text>
						</View>
						<Text className="font-mono text-foreground text-sm tabular-nums">
							{formatCredits(listing.price)}
						</Text>
						{me.signedIn && !own ? (
							<Button
								accessibilityLabel={`Buy for ${formatCredits(listing.price)} from ${listing.seller.name}`}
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
