import {
	type CreateListingBody,
	type CreateListingResult,
	type InventoryEntry,
	type Items,
	LISTING_PRICE_MULTIPLIER,
} from "@hype/contracts/market";
import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { Button, cn, Input } from "heroui-native";
import { useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { ItemThumb, Refresh, SignInPrompt, StateView } from "@/components/ui";
import { rollback, snapshot } from "@/hooks/optimistic";
import { useApi } from "@/hooks/use-api";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useUserId } from "@/hooks/use-me";
import { mapItems } from "@/lib/cache";
import { showAlert } from "@/lib/dialog";
import { formatCredits, formatCreditsFull, parseDollars } from "@/lib/format";
import { canList } from "@/lib/inventory";
import { keys, paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

/** Validation message for the typed price (null = fine or still empty). */
function listingPriceError(
	input: string,
	cents: number | null,
	cap: number | null
): string | null {
	if (input.trim() === "") {
		return null;
	}
	if (cents === null) {
		return "Enter an amount like 4.20";
	}
	if (cap !== null && cents > cap) {
		return `At most ${formatCreditsFull(cap)} (${LISTING_PRICE_MULTIPLIER}× the shop price)`;
	}
	return null;
}

function useCreateListing() {
	const queryClient = useQueryClient();
	return useApiMutation<
		CreateListingBody,
		CreateListingResult,
		Awaited<ReturnType<typeof snapshot>>
	>({
		invalidate: () => [
			keys.marketInventory(),
			keys.myListings(),
			keys.listings(),
			keys.inventory(),
		],
		onError: (_error, _body, saved) => rollback(queryClient, saved),
		onMutate: async (body) => {
			const saved = await snapshot(queryClient, [keys.marketInventory()]);
			queryClient.setQueriesData<Items<InventoryEntry>>(
				{ queryKey: keys.marketInventory() },
				(data) =>
					mapItems(data, (entry) =>
						entry.inventoryItemId === body.inventoryItemId ? null : entry
					)
			);
			return saved;
		},
		request: (body) => ({ body, method: "POST", path: paths.listings }),
		successMessage: (result) => result.message || "Listed on the market",
	});
}

function PriceForm({
	entry,
	onSubmit,
	pending,
}: {
	entry: InventoryEntry;
	onSubmit: (body: CreateListingBody) => void;
	pending: boolean;
}) {
	const [price, setPrice] = useState("");
	const cents = parseDollars(price);
	const cap =
		entry.item.price > 0 ? entry.item.price * LISTING_PRICE_MULTIPLIER : null;
	const priceError = listingPriceError(price, cents, cap);

	const submit = () => {
		if (!cents || priceError) {
			return;
		}
		showAlert(
			"List item",
			`List ${entry.item.name} for ${formatCreditsFull(cents)}? It leaves your inventory until it sells or you remove the listing.`,
			[
				{ style: "cancel", text: "Cancel" },
				{
					onPress: () =>
						onSubmit({
							inventoryItemId: entry.inventoryItemId,
							price: (cents / 100).toFixed(2),
						}),
					text: "List",
				},
			]
		);
	};

	return (
		<View className="gap-3 rounded-lg border border-border bg-surface p-3">
			<View className="flex-row items-center gap-3">
				<ItemThumb uri={entry.item.image} />
				<View className="flex-1">
					<Text className="font-medium text-foreground" numberOfLines={1}>
						{entry.item.name}
					</Text>
					<Text className="text-muted text-xs">
						{entry.item.price > 0
							? `Shop price ${formatCredits(entry.item.price)}`
							: "Not sold in the shop"}
					</Text>
				</View>
			</View>
			<Input
				accessibilityHint="Price in dollars"
				accessibilityLabel="Listing price"
				inputMode="decimal"
				isInvalid={priceError !== null}
				keyboardType="decimal-pad"
				onChangeText={setPrice}
				onSubmitEditing={submit}
				placeholder="Price in $, e.g. 4.20"
				returnKeyType="done"
				value={price}
			/>
			{priceError ? (
				<Text accessibilityLiveRegion="polite" className="text-danger text-xs">
					{priceError}
				</Text>
			) : null}
			<Button
				isDisabled={!cents || priceError !== null || pending}
				onPress={submit}
			>
				<Button.Label>
					{cents ? `List for ${formatCredits(cents)}` : "List item"}
				</Button.Label>
			</Button>
		</View>
	);
}

function EntryRow({
	entry,
	onSelect,
	selected,
}: {
	entry: InventoryEntry;
	onSelect: () => void;
	selected: boolean;
}) {
	const listable = canList(entry);
	return (
		<Pressable
			accessibilityHint={
				listable ? undefined : "Favourited. Unfavourite it to sell it."
			}
			accessibilityLabel={entry.item.name}
			accessibilityRole="radio"
			accessibilityState={{ checked: selected, disabled: !listable }}
			className={cn(
				"flex-row items-center gap-3 border-border border-b px-4 py-3 active:opacity-60",
				selected && "bg-surface",
				!listable && "opacity-50"
			)}
			disabled={!listable}
			onPress={onSelect}
		>
			<ItemThumb size={40} uri={entry.item.image} />
			<View className="flex-1">
				<Text className="text-foreground text-sm" numberOfLines={1}>
					{entry.favourite ? "★ " : ""}
					{entry.item.name}
				</Text>
				<Text className="text-muted text-xs" numberOfLines={1}>
					{listable
						? `${entry.item.quality} · ${entry.item.type}`
						: "Favourited · unfavourite to sell"}
				</Text>
			</View>
			<View
				className={cn(
					"h-4 w-4 rounded-full border border-foreground",
					selected && "bg-foreground"
				)}
			/>
		</Pressable>
	);
}

export default function SellScreen() {
	const userId = useUserId();
	const params = useLocalSearchParams<{ item?: string }>();
	const [selectedId, setSelectedId] = useState<string | null>(
		params.item ?? null
	);
	const [search, setSearch] = useState("");
	const inventory = useApi<Items<InventoryEntry>>(
		userId ? paths.marketInventory : null
	);
	const create = useCreateListing();

	if (!userId) {
		return <SignInPrompt message="Sign in to sell items." />;
	}

	const entries = inventory.data?.items ?? [];
	// A favourite (e.g. deep-linked) is never selected: the server rejects it.
	const selected = entries.find(
		(e) => e.inventoryItemId === selectedId && canList(e)
	);
	const needle = search.trim().toLowerCase();
	const visible = entries.filter(
		(e) => !needle || e.item.name.toLowerCase().includes(needle)
	);

	return (
		<FlatList
			className="flex-1 bg-background"
			data={visible}
			keyboardShouldPersistTaps="handled"
			keyExtractor={(entry) => entry.inventoryItemId}
			ListEmptyComponent={
				<StateView
					empty={{
						description: "Items you own and can trade appear here.",
						icon: "cube-outline",
						title: needle ? "No matching items" : "Nothing to sell",
					}}
					error={inventory.error}
					loading={inventory.loading}
					onRetry={inventory.refresh}
				/>
			}
			ListHeaderComponent={
				<View className="gap-3 px-4 pt-4 pb-3">
					{selected ? (
						<PriceForm
							entry={selected}
							key={selected.inventoryItemId}
							onSubmit={(body) =>
								create.mutate(body, {
									// Per-call: skipped if the modal was already dismissed.
									onSuccess: () => {
										if (router.canGoBack()) {
											router.back();
										}
									},
								})
							}
							pending={create.isPending}
						/>
					) : (
						<Text className="text-muted text-sm">
							Pick the item you want to sell.
						</Text>
					)}
					<Input
						accessibilityLabel="Search your items"
						autoCapitalize="none"
						autoCorrect={false}
						onChangeText={setSearch}
						placeholder="Search your items"
						value={search}
					/>
				</View>
			}
			refreshControl={
				<Refresh
					onRefresh={inventory.refresh}
					refreshing={inventory.refreshing}
				/>
			}
			renderItem={({ item: entry }) => (
				<EntryRow
					entry={entry}
					onSelect={() => setSelectedId(entry.inventoryItemId)}
					selected={entry.inventoryItemId === selectedId}
				/>
			)}
		/>
	);
}
