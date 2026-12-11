import type { BuyTicketsResult, LotteryView } from "@hype/contracts/casino";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Input } from "heroui-native";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import {
	InfoRow,
	ItemThumb,
	Refresh,
	SectionTitle,
	StateView,
} from "@/components/ui";
import { rollback, snapshot } from "@/hooks/optimistic";
import { useApi, usePullToRefresh } from "@/hooks/use-api";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useLiveRefresh } from "@/hooks/use-live";
import { useUserId } from "@/hooks/use-me";
import { keyedByOccurrence } from "@/lib/cache";
import { showAlert } from "@/lib/dialog";
import {
	formatCountdown,
	formatCredits,
	formatNumber,
	plural,
} from "@/lib/format";
import { keys, paths } from "@/lib/query-keys";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

interface BuyVars {
	amount: number;
	lotteryId: string;
	start: number;
}

function useBuyTickets() {
	const queryClient = useQueryClient();
	return useApiMutation<
		BuyVars,
		BuyTicketsResult,
		Awaited<ReturnType<typeof snapshot>>
	>({
		invalidate: ({ lotteryId }) => [
			keys.lottery(),
			[...keys.all, paths.lotteryMine(lotteryId)],
			keys.me(),
		],
		onError: (_error, _vars, saved) => rollback(queryClient, saved),
		onMutate: async ({ amount }) => {
			const saved = await snapshot(queryClient, [keys.lottery()]);
			queryClient.setQueryData<LotteryView>(keys.lottery(), (view) =>
				view
					? {
							...view,
							luckycoins:
								view.luckycoins === null ? null : view.luckycoins - amount,
							myTickets: view.myTickets + amount,
						}
					: view
			);
			return saved;
		},
		request: ({ amount, lotteryId, start }) => ({
			body: { amount, start },
			method: "POST",
			path: paths.lotteryTickets(lotteryId),
		}),
		successMessage: (result) =>
			result.purchased.length > 0
				? `Bought ${plural(result.purchased.length, "ticket")}${result.taken.length > 0 ? ` (${result.taken.length} were taken)` : ""}`
				: "Those numbers are taken — try another start number",
	});
}

function Stepper({
	label,
	max,
	min,
	onChange,
	value,
}: {
	label: string;
	max: number;
	min: number;
	onChange: (value: number) => void;
	value: number;
}) {
	const step = (delta: number) =>
		onChange(Math.min(max, Math.max(min, value + delta)));
	return (
		<View
			accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
			accessibilityLabel={label}
			accessibilityRole="adjustable"
			accessibilityValue={{ max, min, now: value }}
			accessible
			className="flex-row items-center justify-between rounded-lg border border-border bg-surface"
			onAccessibilityAction={(event) =>
				step(event.nativeEvent.actionName === "increment" ? 1 : -1)
			}
		>
			<Pressable
				accessibilityLabel={`Fewer ${label}`}
				className="px-5 py-3 active:opacity-60"
				onPress={() => step(-1)}
			>
				<Text className="font-semibold text-foreground text-lg">−</Text>
			</Pressable>
			<Text className="font-mono text-foreground text-lg tabular-nums">
				{value}
			</Text>
			<Pressable
				accessibilityLabel={`More ${label}`}
				className="px-5 py-3 active:opacity-60"
				onPress={() => step(1)}
			>
				<Text className="font-semibold text-foreground text-lg">+</Text>
			</Pressable>
		</View>
	);
}

export default function LotteryScreen() {
	const userId = useUserId();
	const liveRefresh = useLiveRefresh(30_000);
	const view = useApi<LotteryView>(paths.lottery, undefined, liveRefresh);
	const lotteryId = view.data?.lottery.id;
	const mine = useApi<{ items: number[] }>(
		userId && lotteryId ? paths.lotteryMine(lotteryId) : null
	);
	const buy = useBuyTickets();
	const pull = usePullToRefresh(view.refresh, mine.refresh);
	const [amount, setAmount] = useState(1);
	const [start, setStart] = useState("");

	const { data } = view;
	if (!data) {
		return (
			<View className="flex-1 bg-background">
				<StateView
					error={view.error}
					loading={view.loading}
					onRetry={view.refresh}
				/>
			</View>
		);
	}
	const { lottery, rules } = data;
	const maxAmount = Math.min(rules.maxBatch, data.luckycoins ?? rules.maxBatch);
	const startNumber = Number.parseInt(start, 10);
	const validStart =
		Number.isInteger(startNumber) &&
		startNumber >= 1 &&
		startNumber + amount - 1 <= rules.maxTicket;

	const confirm = () => {
		const first = validStart
			? startNumber
			: 1 +
				Math.floor(Math.random() * Math.max(1, rules.maxTicket - amount + 1));
		showAlert(
			"Buy tickets",
			`Buy ${plural(amount, "ticket")} (#${first}–#${first + amount - 1}) for ${plural(amount, "lucky coin")}? Numbers already taken are skipped and not charged.`,
			[
				{ style: "cancel", text: "Cancel" },
				{
					onPress: () =>
						buy.mutate({ amount, lotteryId: lottery.id, start: first }),
					text: "Buy",
				},
			]
		);
	};

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="pb-10"
			keyboardShouldPersistTaps="handled"
			refreshControl={
				<Refresh onRefresh={pull.refresh} refreshing={pull.refreshing} />
			}
		>
			<View className="items-center gap-1 px-4 pt-6">
				<Text className="text-muted text-xs uppercase tracking-wider">
					Lottery #{lottery.number}
				</Text>
				<Text className="font-bold text-4xl text-foreground tabular-nums">
					{formatCredits(lottery.pot)}
				</Text>
				<Text className="text-muted text-sm">
					Draw in {formatCountdown(lottery.drawAt)}
				</Text>
			</View>
			<View className="mt-4 border-border border-t">
				<InfoRow
					label="Tickets sold"
					value={formatNumber(lottery.ticketCount)}
				/>
				<InfoRow label="Your tickets" value={formatNumber(data.myTickets)} />
				<InfoRow label="Your chance" value={`${data.chance.toFixed(2)}%`} />
				{data.luckycoins === null ? null : (
					<InfoRow label="Lucky coins" value={formatNumber(data.luckycoins)} />
				)}
			</View>

			{userId && lottery.status === "open" ? (
				<View className="gap-3 px-4 pt-5">
					<Text className="font-semibold text-foreground">Buy tickets</Text>
					<Stepper
						label="tickets"
						max={Math.max(1, maxAmount)}
						min={1}
						onChange={setAmount}
						value={amount}
					/>
					<Input
						accessibilityHint="Leave empty for a random number"
						accessibilityLabel="First ticket number"
						inputMode="numeric"
						keyboardType="number-pad"
						onChangeText={(text) => setStart(text.replace(/\D/gu, ""))}
						placeholder={`First number (1–${rules.maxTicket}), empty = random`}
						value={start}
					/>
					<Button
						isDisabled={
							buy.isPending || maxAmount < 1 || (start !== "" && !validStart)
						}
						onPress={confirm}
					>
						<Button.Label>
							{maxAmount < 1
								? "No lucky coins"
								: `Buy ${plural(amount, "ticket")}`}
						</Button.Label>
					</Button>
				</View>
			) : null}
			{userId ? null : (
				<Text className="px-4 pt-4 text-center text-muted text-sm">
					Sign in on the Me tab to buy tickets.
				</Text>
			)}

			{(mine.data?.items.length ?? 0) > 0 ? (
				<>
					<SectionTitle>Your numbers</SectionTitle>
					<View className="flex-row flex-wrap gap-1.5 px-4">
						{mine.data?.items.slice(0, 200).map((n) => (
							<View className="rounded border border-border px-2 py-1" key={n}>
								<Text className="font-mono text-foreground text-xs">#{n}</Text>
							</View>
						))}
					</View>
				</>
			) : null}

			{data.items.length > 0 ? (
				<>
					<SectionTitle>In the pot</SectionTitle>
					<View className="border-border border-t">
						{keyedByOccurrence(data.items).map(({ item, key }) => (
							<View
								accessible
								className="flex-row items-center gap-3 border-border border-b px-4 py-2.5"
								key={key}
							>
								<ItemThumb size={36} uri={item.image} />
								<Text
									className="flex-1 text-foreground text-sm"
									numberOfLines={1}
								>
									{item.name}
								</Text>
							</View>
						))}
					</View>
				</>
			) : null}
		</ScrollView>
	);
}
