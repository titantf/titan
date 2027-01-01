import { itemTypeName } from "@hype/contracts/item-type-names";
import {
	type CreateListingBody,
	type CreateListingResult,
	type InventoryEntry,
	type Items,
	LISTING_PRICE_MULTIPLIER,
} from "@hype/contracts/market";
import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native/button";
import { Input } from "heroui-native/input";
import { cn } from "heroui-native/utils";
import { useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { CurrencyAmount, CurrencyIcon } from "@/components/currency-amount";
import { ItemThumb, Refresh, SignInPrompt, StateView } from "@/components/ui";
import { rollback, snapshot } from "@/hooks/optimistic";
import { useApi } from "@/hooks/use-api";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useUserId } from "@/hooks/use-me";
import { mapItems } from "@/lib/cache";
import { showAlert } from "@/lib/dialog";
import { formatCredits, formatCreditsFull, parseDollars } from "@/lib/format";
import { canList, listRefusal } from "@/lib/inventory";
import { copyMarks, copyName } from "@/lib/item-copy";
import { capHint, listingCap } from "@/lib/listings";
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
		return `At most ${formatCreditsFull(cap)} credits (${LISTING_PRICE_MULTIPLIER}× the shop price)`;
	}
	return null;
}

/** What the shop asks for the item: credits, gems, or nothing. */
function ShopPrice({ item }: { item: InventoryEntry["item"] }) {
	if (item.shopValue !== undefined) {
		return (
			<View className="flex-row items-center gap-1">
				<Text className="text-muted text-xs">Sold for gems, worth</Text>
				<CurrencyAmount amount={item.shopValue} currency="credits" />
			</View>
		);
	}
	return item.price > 0 ? (
		<View className="flex-row items-center gap-1">
			<Text className="text-muted text-xs">Shop price</Text>
			<CurrencyAmount amount={item.price} currency="credits" />
		</View>
	) : (
		<Text className="text-muted text-xs">Not sold in the shop</Text>
	);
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
			keys.browse(),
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
		once: true,
		request: (body) => ({ body, method: "POST", path: paths.listings }),
		successMessage: (result) => result.message || "Listed on the market",
	});
}

function PriceForm({
	entry,
	onChangePrice,
	onSubmit,
	pending,
	price,
}: {
	entry: InventoryEntry;
	onChangePrice: (price: string) => void;
	onSubmit: (body: CreateListingBody) => void;
	pending: boolean;
	price: string;
}) {
	const cents = parseDollars(price);
	const name = copyName(entry.item);
	const cap = listingCap(entry.item);
	const priceError = listingPriceError(price, cents, cap);

	const submit = () => {
		if (!cents || priceError) {
			return;
		}
		showAlert(
			"List item",
			`List ${name} for ${formatCreditsFull(cents)} credits? It leaves your inventory until it sells or you remove the listing.`,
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
				<ItemThumb item={entry.item} />
				<View className="flex-1">
					<Text className="font-medium text-foreground">{name}</Text>
					{copyMarks(entry.item).map((mark) => (
						<Text className="text-muted text-xs" key={mark}>
							{mark}
						</Text>
					))}
					<ShopPrice item={entry.item} />
				</View>
			</View>
			<Input
				accessibilityHint="Price in dollars"
				accessibilityLabel="Listing price"
				className="android:[elevation:0]"
				inputMode="decimal"
				isInvalid={priceError !== null}
				keyboardType="decimal-pad"
				onChangeText={onChangePrice}
				onSubmitEditing={submit}
				placeholder="Price in $, e.g. 4.20"
				returnKeyType="done"
				value={price}
			/>
			{priceError ? (
				<Text accessibilityLiveRegion="polite" className="text-danger text-xs">
					{priceError}
				</Text>
			) : (
				<Text className="text-muted text-xs">{capHint(entry.item)}</Text>
			)}
			<Button
				accessibilityLabel={
					cents ? `List for ${formatCreditsFull(cents)} credits` : "List item"
				}
				isDisabled={!cents || priceError !== null || pending}
				onPress={submit}
			>
				<Button.Label>{cents ? "List for" : "List item"}</Button.Label>
				{cents ? <CurrencyIcon currency="credits" /> : null}
				{cents ? <Button.Label>{formatCredits(cents)}</Button.Label> : null}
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
	const refusal = listRefusal(entry);
	const listable = refusal === null;
	const name = copyName(entry.item);
	const about = [
		entry.item.quality,
		itemTypeName(entry.item.type),
		...copyMarks(entry.item),
	].join(" · ");
	return (
		<Pressable
			accessibilityHint={refusal ?? undefined}
			accessibilityLabel={`${name}, ${about}`}
			accessibilityRole="radio"
			accessibilityState={{ checked: selected, disabled: !listable }}
			className={cn(
				"flex-row items-center gap-3 border-border border-b px-4 py-3 active:opacity-60",
				selected && "bg-surface"
			)}
			disabled={!listable}
			onPress={onSelect}
		>
			{/* Only the picture and the circle fade: the reason must stay readable. */}
			<View className={cn(!listable && "opacity-50")}>
				<ItemThumb item={entry.item} size={40} />
			</View>
			<View className="flex-1">
				<Text
					className={cn("text-sm", listable ? "text-foreground" : "text-muted")}
					numberOfLines={1}
				>
					{entry.favourite ? "★ " : ""}
					{name}
				</Text>
				<Text className="text-muted text-xs" numberOfLines={2}>
					{refusal ?? about}
				</Text>
			</View>
			<View
				className={cn(
					"h-4 w-4 rounded-full border border-foreground",
					selected && "bg-foreground",
					!listable && "opacity-50"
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
	// Here, not in the form: that one is gone while the listing is sent, and a
	// refused listing must come back with its price.
	const [price, setPrice] = useState("");
	const [search, setSearch] = useState("");
	const inventory = useApi<Items<InventoryEntry>>(
		userId ? paths.marketInventory : null
	);
	const create = useCreateListing();
	const select = (id: string) => {
		if (id !== selectedId) {
			setPrice("");
			setSelectedId(id);
		}
	};

	if (!userId) {
		return <SignInPrompt message="Sign in to sell items." />;
	}

	const entries = inventory.data?.items ?? [];
	// A copy that cannot be listed (e.g. deep-linked) is never selected: the
	// server rejects it.
	const selected = entries.find(
		(e) => e.inventoryItemId === selectedId && canList(e)
	);
	const needle = search.trim().toLowerCase();
	const visible = entries.filter(
		({ item }) =>
			!needle || `${copyName(item)} ${item.name}`.toLowerCase().includes(needle)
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
							onChangePrice={setPrice}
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
							price={price}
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
						className="android:[elevation:0]"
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
					onSelect={() => select(entry.inventoryItemId)}
					selected={entry.inventoryItemId === selectedId}
				/>
			)}
		/>
	);
}
