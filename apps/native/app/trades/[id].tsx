import { itemTypeName } from "@hype/contracts/item-type-names";
import type { OfferSide, TradeOffer } from "@hype/contracts/market";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native/button";
import { cn } from "heroui-native/utils";
import { ScrollView, Text, View } from "react-native";

import { CurrencyAmount } from "@/components/currency-amount";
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
import { useNow } from "@/hooks/use-now";
import { useTradeAction } from "@/hooks/use-trade-action";
import { showAlert } from "@/lib/dialog";
import { formatCountdown, formatDateTime, htmlToText } from "@/lib/format";
import { copyMarks, copyName } from "@/lib/item-copy";
import { paths } from "@/lib/query-keys";
import {
	acceptQuestion,
	goneNote,
	STATUS_LABEL,
	sidesOf,
	type TradeAction,
	taxNote,
	tradeActions,
} from "@/lib/trades";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

function SideList({
	receiver,
	side,
	taxPercent,
	title,
}: {
	/** "You get" or "They get", before what is left after the tax. */
	receiver: string;
	side: OfferSide;
	taxPercent?: number;
	title: string;
}) {
	const tax = taxNote(side, taxPercent);
	return (
		<View>
			<SectionTitle>{title}</SectionTitle>
			<View className="border-border border-t">
				{side.items.map(({ gone, inventoryItemId, item }) => (
					<View
						accessible
						className="flex-row items-center gap-3 border-border border-b px-4 py-2.5"
						key={inventoryItemId}
					>
						<View className={cn(gone && "opacity-50")}>
							<ItemThumb item={item} size={40} />
						</View>
						<View className="flex-1">
							<Text
								className={cn(
									"text-sm",
									gone ? "text-muted" : "text-foreground"
								)}
							>
								{item ? copyName(item) : "Unknown item"}
							</Text>
							{item ? (
								<Text className="text-muted text-xs">
									{item.quality} · {itemTypeName(item.type)}
								</Text>
							) : null}
							{(item ? copyMarks(item) : []).map((mark) => (
								<Text className="text-muted text-xs" key={mark}>
									{mark}
								</Text>
							))}
							{gone ? (
								<Text className="text-danger text-xs">No longer available</Text>
							) : null}
						</View>
					</View>
				))}
				{side.credits > 0 ? (
					<InfoRow
						label="Credits"
						value={
							<CurrencyAmount
								amount={side.credits}
								className="text-foreground text-sm"
								currency="credits"
							/>
						}
					/>
				) : null}
				{side.gems > 0 ? (
					<InfoRow
						label="Gems"
						value={
							<CurrencyAmount
								amount={side.gems}
								className="text-foreground text-sm"
								currency="gems"
							/>
						}
					/>
				) : null}
				{tax ? (
					<Text className="px-4 py-3 text-muted text-sm">
						{receiver} {tax}
					</Text>
				) : null}
				{side.items.length === 0 && side.credits === 0 && side.gems === 0 ? (
					<Text className="px-4 py-3 text-muted text-sm">Nothing</Text>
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
	const now = useNow();

	if (!userId) {
		return <SignInPrompt message="Sign in to see this trade offer." />;
	}
	const { data } = offer;
	if (!data) {
		return (
			<View className="flex-1 bg-background">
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
			accept: acceptQuestion(data),
			cancel: "Withdraw this offer?",
			decline: `Decline ${theirs.user.name}'s offer?`,
		};
		showAlert(LABELS[kind], body[kind], [
			{ style: "cancel", text: "Back" },
			{
				onPress: () =>
					action.mutate({
						action: kind,
						id: data.id,
						looks: data.looks,
						taxPercent: data.taxPercent,
					}),
				style: kind === "accept" ? "default" : "destructive",
				text: kind === "accept" ? "Accept" : "Confirm",
			},
		]);
	};
	const actions = tradeActions(data);
	const gone = data.status === "pending" ? goneNote(data) : null;

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="pb-10"
			refreshControl={
				<Refresh onRefresh={offer.refresh} refreshing={offer.refreshing} />
			}
		>
			<Stack.Screen options={{ title: `Offer #${data.ref}` }} />
			<View className="flex-row items-center gap-3 px-4 pt-5">
				<Avatar size={44} uri={theirs.user.avatar} />
				<View className="flex-1">
					<Text className="font-semibold text-foreground text-lg">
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
				<Text className="px-4 pt-2 text-muted text-xs">
					Expires in {formatCountdown(data.expiresAt, now)}
				</Text>
			) : null}
			{data.message ? (
				<View className="mx-4 mt-4 rounded-lg border border-border bg-surface p-3">
					<Text className="text-foreground text-sm">
						{htmlToText(data.message)}
					</Text>
				</View>
			) : null}
			<SideList
				receiver="They get"
				side={mine}
				taxPercent={data.taxPercent}
				title="You give"
			/>
			<SideList
				receiver="You get"
				side={theirs}
				taxPercent={data.taxPercent}
				title="You get"
			/>
			{gone ? (
				<Text className="px-4 pt-4 text-danger text-sm">{gone}</Text>
			) : null}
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
