import type {
	InspectResult,
	LoadoutResponse,
	LoadoutSlotDef,
} from "@hype/contracts/inventory";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { ScrollView, Text, View } from "react-native";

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
	useSellItem,
	useUseItem,
} from "@/hooks/use-inventory-actions";
import { useUserId } from "@/hooks/use-me";
import { showAlert } from "@/lib/dialog";
import { formatCredits, formatCreditsFull, htmlToText } from "@/lib/format";
import { paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

function ItemActions({ data }: { data: InspectResult }) {
	const { actions, item } = data;
	const canEquip = (actions?.equipSlots.length ?? 0) > 0;
	const loadout = useApi<LoadoutResponse>(canEquip ? paths.loadout : null);
	const favourite = useFavouriteItem();
	const sell = useSellItem();
	const equip = useEquipItem();
	const consume = useUseItem();
	if (!actions) {
		return null;
	}

	const confirmSell = () =>
		showAlert(
			"Sell to the shop",
			`Sell ${item.name} for ${formatCreditsFull(actions.sellPrice)}? This cannot be undone.`,
			[
				{ style: "cancel", text: "Cancel" },
				{
					onPress: () =>
						sell.mutate(item.id, {
							// Per-call callback: skipped if the user already left.
							onSuccess: () => {
								if (router.canGoBack()) {
									router.back();
								}
							},
						}),
					style: "destructive",
					text: "Sell",
				},
			]
		);
	const doEquip = (slot: LoadoutSlotDef) =>
		equip.mutate({
			id: item.id,
			preset: loadout.data?.activePreset ?? 0,
			slot: slot.slot,
		});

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
				{actions.primary === "use" ? (
					<Button
						isDisabled={consume.isPending}
						onPress={() => consume.mutate(item.id)}
					>
						<Button.Label>Use item</Button.Label>
					</Button>
				) : null}
				{actions.equipSlots.map((slot) => (
					<Button
						accessibilityLabel={`Equip as ${slot.label}`}
						isDisabled={equip.isPending || loadout.loading}
						key={`${slot.slot}`}
						onPress={() => doEquip(slot)}
						variant="secondary"
					>
						<Button.Label>Equip · {slot.label}</Button.Label>
					</Button>
				))}
				{item.favourite || actions.marketLocked ? null : (
					<Button
						onPress={() =>
							router.push({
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
						isDisabled={sell.isPending}
						onPress={confirmSell}
						variant="danger-soft"
					>
						<Button.Label>
							Sell to shop · {formatCredits(actions.sellPrice)}
						</Button.Label>
					</Button>
				) : null}
				{actions.primary === "in-game" ||
				actions.primary === "open-fragment" ? (
					<Text className="text-center text-muted text-xs">
						This item is used in-game.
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

	if (!userId) {
		return <SignInPrompt message="Sign in to manage your items." />;
	}
	const { data } = inspect;
	if (!data) {
		return (
			<View className="flex-1 bg-background">
				<StateView
					error={inspect.error}
					loading={inspect.loading}
					onRetry={inspect.refresh}
				/>
			</View>
		);
	}
	const { actions, item } = data;

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="pb-10"
			refreshControl={
				<Refresh onRefresh={inspect.refresh} refreshing={inspect.refreshing} />
			}
		>
			<Stack.Screen options={{ title: item.name }} />
			<View className="items-center gap-2 px-4 pt-6">
				<ItemThumb size={120} uri={item.image} />
				<Text className="text-center font-semibold text-foreground text-xl">
					{item.name}
				</Text>
				<Text className="text-muted text-sm">
					{item.quality} · {itemTypeName(item.type)}
				</Text>
			</View>
			{item.description ? (
				<Text className="px-4 pt-4 text-muted text-sm">
					{htmlToText(item.description)}
				</Text>
			) : null}
			<SectionTitle>Details</SectionTitle>
			<View className="border-border border-t">
				{item.price > 0 ? (
					<InfoRow label="Shop price" value={formatCredits(item.price)} />
				) : null}
				{actions?.sellable ? (
					<InfoRow label="Sells for" value={formatCredits(actions.sellPrice)} />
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
