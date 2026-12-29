import type { BuyTicketsResult, LotteryView } from "@hype/contracts/casino";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "heroui-native/button";
import { Input } from "heroui-native/input";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { CurrencyAmount } from "@/components/currency-amount";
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
import { useNow } from "@/hooks/use-now";
import { keyedByOccurrence } from "@/lib/cache";
import { showAlert } from "@/lib/dialog";
import { formatCountdown, formatNumber, plural } from "@/lib/format";
import { copyMarks, copyName } from "@/lib/item-copy";
import { shownNumbers } from "@/lib/lottery";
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
		once: true,
		request: ({ amount, lotteryId, start }) => ({
			body: { amount, start },
			method: "POST",
			path: paths.lotteryTickets(lotteryId),
		}),
		successMessage: (result) =>
			result.purchased.length > 0
				? `Bought ${plural(result.purchased.length, "ticket")}${result.taken.length > 0 ? ` (${result.taken.length} were taken)` : ""}`
				: "Those numbers are taken. Try another start number.",
	});
}

/**
 * The number typed in, else the one of a purchase still unconfirmed (so it is
 * not bought twice, #2470), else a random one.
 */
function firstTicket(input: {
	amount: number;
	maxTicket: number;
	open: BuyVars | null;
	typed: number | null;
}): number {
	const { amount, maxTicket, open, typed } = input;
	if (typed !== null) {
		return typed;
	}
	return open?.amount === amount
		? open.start
		: 1 + Math.floor(Math.random() * Math.max(1, maxTicket - amount + 1));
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
			// iOS reads a bare number as a percentage of the range.
			accessibilityValue={{ text: String(value) }}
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
			<Text className="text-foreground text-lg tabular-nums">{value}</Text>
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
	const now = useNow();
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
	const { more, shown } = shownNumbers(mine.data?.items ?? []);
	const maxAmount = Math.min(rules.maxBatch, data.luckycoins ?? rules.maxBatch);
	const startNumber = Number.parseInt(start, 10);
	const validStart =
		Number.isInteger(startNumber) &&
		startNumber >= 1 &&
		startNumber + amount - 1 <= rules.maxTicket;

	const confirm = () => {
		const open = buy.unconfirmed(paths.lotteryTickets(lottery.id));
		const first = firstTicket({
			amount,
			maxTicket: rules.maxTicket,
			open,
			typed: validStart ? startNumber : null,
		});
		const again =
			open?.amount === amount && open.start === first
				? " Your last try is not confirmed yet: this repeats it and is never charged twice."
				: "";
		showAlert(
			"Buy tickets",
			`Buy ${plural(amount, "ticket")} (#${first}–#${first + amount - 1}) for ${plural(amount, "lucky coin")}? Numbers already taken are skipped and not charged.${again}`,
			[
				{ style: "cancel", text: "Cancel" },
				{
					onPress: () =>
						buy.mutate(
							{ amount, lotteryId: lottery.id, start: first },
							{
								// Never more than the coins that are left can pay for.
								onSuccess: ({ luckycoins }) =>
									setAmount((picked) =>
										Math.max(1, Math.min(picked, luckycoins))
									),
							}
						),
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
				<CurrencyAmount
					amount={lottery.pot}
					className="font-bold text-4xl text-foreground"
					currency="credits"
					size={36}
				/>
				<Text className="text-muted text-sm">
					Draw in {formatCountdown(lottery.drawAt, now)}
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
					<InfoRow
						label="Lucky coins"
						value={
							<CurrencyAmount
								amount={data.luckycoins}
								className="text-foreground text-sm"
								currency="luckycoins"
							/>
						}
					/>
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
					<Text className="text-muted text-xs">
						First ticket number (leave empty for a random one)
					</Text>
					<Input
						accessibilityHint="Leave empty for a random number"
						accessibilityLabel="First ticket number"
						className="android:[elevation:0]"
						inputMode="numeric"
						keyboardType="number-pad"
						onChangeText={(text) => setStart(text.replace(/\D/g, ""))}
						placeholder={`1–${rules.maxTicket}`}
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

			{shown.length > 0 ? (
				<>
					<SectionTitle>Your numbers</SectionTitle>
					<View className="flex-row flex-wrap gap-1.5 px-4">
						{shown.map((n) => (
							<View className="rounded bg-default px-2 py-1" key={n}>
								<Text className="text-foreground text-xs tabular-nums">
									#{n}
								</Text>
							</View>
						))}
						{more ? (
							<Text className="py-1 text-muted text-xs">{more}</Text>
						) : null}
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
								<ItemThumb item={item} size={36} />
								<View className="flex-1">
									<Text className="text-foreground text-sm">
										{copyName(item)}
									</Text>
									{copyMarks(item).map((mark) => (
										<Text className="text-muted text-xs" key={mark}>
											{mark}
										</Text>
									))}
								</View>
							</View>
						))}
					</View>
				</>
			) : null}
		</ScrollView>
	);
}
