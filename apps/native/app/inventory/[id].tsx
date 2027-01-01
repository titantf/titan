import type {
	InspectResult,
	LoadoutResponse,
	LoadoutSlotDef,
} from "@hype/contracts/inventory";
import { quoted } from "@hype/contracts/item-tags";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { strangeLine } from "@hype/contracts/strange";
import { useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native/button";
import { useEffect } from "react";
import { ScrollView, Text, View } from "react-native";

import { CurrencyAmount, CurrencyIcon } from "@/components/currency-amount";
import {
	InfoRow,
	ItemThumb,
	Refresh,
	SectionTitle,
	SignInPrompt,
	StateView,
	ToggleRow,
} from "@/components/ui";
import { useApi } from "@/hooks/use-api";
import {
	useEquipItem,
	useFavouriteItem,
	useItemOnSite,
	useSellItem,
	useUseItem,
} from "@/hooks/use-inventory-actions";
import { useUserId } from "@/hooks/use-me";
import { useNow } from "@/hooks/use-now";
import { apiFetch, isNotFound } from "@/lib/api";
import { showAlert } from "@/lib/dialog";
import { formatCredits, formatCreditsFull, htmlToText } from "@/lib/format";
import { isStuckItem, itemElsewhere } from "@/lib/inventory";
import { copyMarks, copyName } from "@/lib/item-copy";
import { openScreen } from "@/lib/navigate";
import { keys, paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

const leave = () => {
	if (router.canGoBack()) {
		router.back();
	} else {
		router.replace("/inventory");
	}
};

function UseButton({ id }: { id: string }) {
	const consume = useUseItem();
	return (
		<Button
			isDisabled={consume.isPending}
			onPress={() =>
				consume.mutate(id, {
					onSuccess: ({ consumed }) => {
						if (consumed) {
							leave();
						}
					},
				})
			}
		>
			<Button.Label>Use item</Button.Label>
		</Button>
	);
}

function EquipButtons({ id, slots }: { id: string; slots: LoadoutSlotDef[] }) {
	const loadout = useApi<LoadoutResponse>(paths.loadout);
	const equip = useEquipItem();
	const doEquip = (slot: LoadoutSlotDef) => {
		// Never guess the preset: it would change a loadout that is not worn.
		if (!loadout.data) {
			showAlert(
				"Your loadout did not load",
				"Check your connection, then press Equip again."
			);
			loadout.refresh().catch(() => undefined);
			return;
		}
		equip.mutate({
			id,
			preset: loadout.data.activePreset,
			slot: slot.slot,
		});
	};
	return slots.map((slot) => (
		<Button
			accessibilityLabel={`Equip as ${slot.label}`}
			isDisabled={equip.isPending || loadout.loading}
			key={`${slot.slot}`}
			onPress={() => doEquip(slot)}
			variant="secondary"
		>
			<Button.Label>Equip · {slot.label}</Button.Label>
		</Button>
	));
}

function SellButtons({
	actions,
	data,
}: {
	actions: NonNullable<InspectResult["actions"]>;
	data: InspectResult;
}) {
	const { item } = data;
	const sell = useSellItem();
	const confirmSell = () =>
		showAlert(
			"Sell to the shop",
			`Sell ${copyName(item)} for ${formatCreditsFull(actions.sellPrice)} credits? This cannot be undone.`,
			[
				{ style: "cancel", text: "Cancel" },
				{
					onPress: () =>
						sell.mutate(
							{ expectedPayout: actions.sellPrice, id: item.id },
							// Per-call callback: skipped if the user already left.
							{ onSuccess: leave }
						),
					style: "destructive",
					text: "Sell",
				},
			]
		);

	return (
		<>
			{actions.refusals?.market && !actions.marketLocked ? (
				<Button className="h-auto min-h-12" isDisabled variant="secondary">
					<Button.Label className="shrink text-center">
						{data.details?.hold ? "On hold" : "Cannot be sold on the Market"}
					</Button.Label>
				</Button>
			) : null}
			{item.favourite || actions.refusals?.market ? null : (
				<Button
					onPress={() =>
						openScreen({
							params: { item: item.id },
							pathname: "/market/sell",
						})
					}
					variant="secondary"
				>
					<Button.Label>List on the market</Button.Label>
				</Button>
			)}
			{actions.sellable && !item.favourite ? (
				<Button
					accessibilityLabel={`Sell to shop for ${formatCreditsFull(actions.sellPrice)} credits`}
					isDisabled={sell.isPending}
					onPress={confirmSell}
					variant="danger-soft"
				>
					<Button.Label>Sell to shop ·</Button.Label>
					<CurrencyIcon currency="credits" />
					<Button.Label>{formatCredits(actions.sellPrice)}</Button.Label>
				</Button>
			) : null}
		</>
	);
}

function ItemActions({ data }: { data: InspectResult }) {
	const { actions, item } = data;
	const favourite = useFavouriteItem();
	const openOnSite = useItemOnSite();
	const now = useNow();
	if (!actions) {
		return null;
	}
	const elsewhere = itemElsewhere(item, actions.primary, now);

	return (
		<>
			<SectionTitle>Actions</SectionTitle>
			<View className="border-border border-t">
				<ToggleRow
					description="Favourites are protected from quick sell and delete"
					label="Favourite"
					onChange={(value) =>
						favourite.mutate({ favourite: value, id: item.id })
					}
					value={item.favourite}
				/>
			</View>
			<View className="gap-2 px-4 pt-4">
				{elsewhere?.button ? (
					<Button onPress={() => openOnSite(item.id)}>
						<Button.Label>{elsewhere.button}</Button.Label>
					</Button>
				) : null}
				{/* The server refuses to use, equip or sell a stuck item. */}
				{isStuckItem(item) ? null : (
					<>
						{actions.primary === "use" ? <UseButton id={item.id} /> : null}
						{actions.equipSlots.length > 0 ? (
							<EquipButtons id={item.id} slots={actions.equipSlots} />
						) : null}
						<SellButtons actions={actions} data={data} />
					</>
				)}
				{elsewhere ? (
					<Text className="text-center text-muted text-xs">
						{elsewhere.note}
					</Text>
				) : null}
			</View>
		</>
	);
}

export default function InventoryItemScreen() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const userId = useUserId();
	const inspect = useApi<InspectResult>(
		userId && id ? paths.inventoryItem(id) : null
	);
	const queryClient = useQueryClient();
	const opened = inspect.data !== undefined;
	// Opening a new copy takes its "new" mark off, as on the website (#226).
	// The list under this page still shows the mark, so it loads again (#6481).
	// The item itself opened fine, so a failure says nothing.
	useEffect(() => {
		if (opened && id) {
			apiFetch<{ updated: number }>(paths.inventorySeen, {
				body: { ids: [id] },
				method: "POST",
			})
				.then(({ updated }) =>
					updated > 0
						? queryClient.invalidateQueries({ queryKey: keys.inventory() })
						: undefined
				)
				.catch(() => undefined);
		}
	}, [id, opened, queryClient]);

	if (!userId) {
		return <SignInPrompt message="Sign in to manage your items." />;
	}
	const { data } = inspect;
	// Used, sold or opened elsewhere: `inspect.error` is empty while an old
	// answer is kept, so the page would still offer to use the copy.
	const gone = isNotFound(inspect.failure) ? inspect.failure : null;
	if (!data || gone) {
		return (
			<View className="flex-1 bg-background">
				<StateView
					error={gone ?? inspect.error}
					loading={inspect.loading}
					onRetry={inspect.refresh}
				/>
			</View>
		);
	}
	const { actions, item } = data;
	const name = copyName(item);

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="pb-10"
			refreshControl={
				<Refresh onRefresh={inspect.refresh} refreshing={inspect.refreshing} />
			}
		>
			<Stack.Screen options={{ title: name }} />
			<View className="items-center gap-2 px-4 pt-6">
				<ItemThumb item={item} size={120} />
				<Text className="text-center font-semibold text-foreground text-xl">
					{name}
				</Text>
				<Text className="text-muted text-sm">
					{item.quality} · {itemTypeName(item.type)}
				</Text>
				{data.details?.hold ? (
					<Text className="text-center text-foreground text-sm">
						{data.details.hold.text}
					</Text>
				) : null}
			</View>
			{copyMarks(item).map((mark) => (
				<Text className="px-4 pt-4 text-muted text-sm" key={mark}>
					{mark}
				</Text>
			))}
			{item.customText ? (
				<Text className="px-4 pt-4 text-foreground text-sm">
					{quoted(item.customText)}
				</Text>
			) : null}
			{item.strange ? (
				<Text className="px-4 pt-4 text-foreground text-sm">
					{strangeLine(item.strange)}
				</Text>
			) : null}
			{item.description ? (
				<Text className="px-4 pt-4 text-muted text-sm">
					{htmlToText(item.description)}
				</Text>
			) : null}
			{item.failChance ? (
				<Text className="px-4 pt-4 text-foreground text-sm">
					This item has a {item.failChance}% chance to fail when you use it. A
					failed use does nothing and still uses up the item.
				</Text>
			) : null}
			<SectionTitle>Details</SectionTitle>
			<View className="border-border border-t">
				{item.price > 0 ? (
					<InfoRow
						label="Shop price"
						value={
							<CurrencyAmount
								amount={item.price}
								className="text-foreground text-sm"
								currency="credits"
							/>
						}
					/>
				) : null}
				{actions?.sellable && !isStuckItem(item) ? (
					<InfoRow
						label="Sells for"
						value={
							<CurrencyAmount
								amount={actions.sellPrice}
								className="text-foreground text-sm"
								currency="credits"
							/>
						}
					/>
				) : null}
				{item.count > 1 ? (
					<InfoRow label="Copies" value={String(item.count)} />
				) : null}
				{item.limited ? <InfoRow label="Limited" value="Yes" /> : null}
			</View>
			<ItemActions data={data} />
		</ScrollView>
	);
}
