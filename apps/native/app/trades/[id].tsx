import type { OfferSide, TradeOffer } from "@hype/contracts/market";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { ScrollView, Text, View } from "react-native";

import {
	Avatar,
	InfoRow,
	ItemThumb,
	Pill,
	Refresh,
	SectionTitle,
	SignInPrompt,
	StateView,
} from "@/components/ui";
import { useApi } from "@/hooks/use-api";
import { useUserId } from "@/hooks/use-me";
import { useTradeAction } from "@/hooks/use-trade-action";
import { showAlert } from "@/lib/dialog";
import {
	formatCountdown,
	formatCredits,
	formatDateTime,
	formatNumber,
	htmlToText,
} from "@/lib/format";
import { paths } from "@/lib/query-keys";
import type { TradeAction } from "@/lib/trades";
import {
	describeSide,
	STATUS_LABEL,
	sidesOf,
	tradeActions,
} from "@/lib/trades";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

function SideList({ side, title }: { side: OfferSide; title: string }) {
	return (
		<View>
			<SectionTitle>{title}</SectionTitle>
			<View className="border-border border-t">
				{side.items.map(({ inventoryItemId, item }) => (
					<View
						accessible
						className="border-border flex-row items-center gap-3 border-b px-4 py-2.5"
						key={inventoryItemId}
					>
						<ItemThumb size={40} uri={item?.image} />
						<View className="flex-1">
							<Text className="text-foreground text-sm" numberOfLines={1}>
								{item?.name ?? "Unknown item"}
							</Text>
							{item ? (
								<Text className="text-muted text-xs" numberOfLines={1}>
									{item.quality} · {item.type}
								</Text>
							) : null}
						</View>
					</View>
				))}
				{side.credits > 0 ? (
					<InfoRow label="Credits" value={formatCredits(side.credits)} />
				) : null}
				{side.gems > 0 ? (
					<InfoRow label="Gems" value={formatNumber(side.gems)} />
				) : null}
				{side.items.length === 0 && side.credits === 0 && side.gems === 0 ? (
					<Text className="text-muted px-4 py-3 text-sm">Nothing</Text>
				) : null}
			</View>
		</View>
	);
}

const LABELS: Record<TradeAction, string> = {
	accept: "Accept offer",
	cancel: "Cancel offer",
	decline: "Decline",
};

export default function TradeScreen() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const userId = useUserId();
	const offer = useApi<TradeOffer>(userId && id ? paths.trade(id) : null);
	const action = useTradeAction();

	if (!userId) {
		return <SignInPrompt message="Sign in to see this trade offer." />;
	}
	const { data } = offer;
	if (!data) {
		return (
			<View className="bg-background flex-1">
				<StateView
					error={offer.error}
					loading={offer.loading}
					onRetry={offer.refresh}
				/>
			</View>
		);
	}

	const { mine, theirs } = sidesOf(data);
	const confirm = (kind: TradeAction) => {
		const body: Record<TradeAction, string> = {
			accept: `You give ${describeSide(mine)} and get ${describeSide(theirs)}. This cannot be undone.`,
			cancel: "Withdraw this offer?",
			decline: `Decline ${theirs.user.name}'s offer?`,
		};
		showAlert(LABELS[kind], body[kind], [
			{ style: "cancel", text: "Back" },
			{
				onPress: () => action.mutate({ action: kind, id: data.id }),
				style: kind === "accept" ? "default" : "destructive",
				text: kind === "accept" ? "Accept" : "Confirm",
			},
		]);
	};
	const actions = tradeActions(data);

	return (
		<ScrollView
			className="bg-background flex-1"
			contentContainerClassName="pb-10"
			refreshControl={
				<Refresh onRefresh={offer.refresh} refreshing={offer.refreshing} />
			}
		>
			<Stack.Screen options={{ title: `Offer #${data.ref}` }} />
			<View className="flex-row items-center gap-3 px-4 pt-5">
				<Avatar size={44} uri={theirs.user.avatar} />
				<View className="flex-1">
					<Text
						className="text-foreground text-lg font-semibold"
						numberOfLines={1}
					>
						{theirs.user.name}
					</Text>
					<Text className="text-muted text-xs">
						{data.role === "sender" ? "You sent this offer" : "Sent to you"} ·{" "}
						{formatDateTime(data.createdAt)}
					</Text>
				</View>
				<Pill inverted={data.status === "pending"}>
					{STATUS_LABEL[data.status]}
				</Pill>
			</View>
			{data.status === "pending" ? (
				<Text className="text-muted px-4 pt-2 text-xs">
					Expires in {formatCountdown(data.expiresAt)}
				</Text>
			) : null}
			{data.message ? (
				<View className="border-border bg-surface mx-4 mt-4 rounded-lg border p-3">
					<Text className="text-foreground text-sm">
						{htmlToText(data.message)}
					</Text>
				</View>
			) : null}
			<SideList side={mine} title="You give" />
			<SideList side={theirs} title="You get" />
			{actions.length > 0 ? (
				<View className="gap-2 px-4 pt-6">
					{actions.map((kind) => (
						<Button
							accessibilityLabel={LABELS[kind]}
							isDisabled={action.isPending}
							key={kind}
							onPress={() => confirm(kind)}
							variant={kind === "accept" ? "primary" : "secondary"}
						>
							<Button.Label>{LABELS[kind]}</Button.Label>
						</Button>
					))}
				</View>
			) : null}
		</ScrollView>
	);
}
