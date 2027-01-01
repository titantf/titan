"use client";

import {
	LOTTERY_BATCH_MAX,
	type LotteryBatchResult,
} from "@hype/contracts/casino";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
	holdBulkJob,
	openBulkResult,
	releaseBulkJob,
} from "@/components/bulk-jobs/bulk-store";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { sendAttempt, useAttemptKeys } from "@/lib/attempt-keys";
import { formatNumber } from "@/lib/format";
import { LOTTERY_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";
import { countLabel, maxTicketPurchase } from "./format";
import { QuickAmounts } from "./quick-stake-bar";
import { useRowStart } from "./use-row-start";

/** Ticket chips in "Auto buy" (1 lucky coin each). */
const TICKET_CHIPS = [10, 50, 100, 500];

type Mode = "random" | "row";

const MODES: { label: string; value: Mode }[] = [
	{ label: "Random numbers", value: "random" },
	{ label: "In a row", value: "row" },
];

/**
 * "Auto buy": N random free tickets in one request (#1226, the default), or
 * N consecutive numbers from a starting number. Both cost 1 lucky coin a
 * ticket and every ticket has the same odds.
 */
export function AutoBuyDialog({
	defaultStart,
	luckycoins,
	maxBatch,
	onBuy,
	onOpenChange,
	onRandom,
	open,
	pending,
}: {
	defaultStart: number;
	luckycoins: number;
	maxBatch: number;
	/** Consecutive tickets from `start`; `done` runs once they are bought. */
	onBuy: (start: number, amount: number, done: () => void) => void;
	onOpenChange: (open: boolean) => void;
	/** `count` random free tickets. */
	onRandom: (count: number) => void;
	open: boolean;
	pending: boolean;
}) {
	const [mode, setMode] = useState<Mode>("random");
	const [amount, setAmount] = useState("");
	const start = useRowStart(defaultStart);
	const random = mode === "random";
	const amountValue = Number(amount);
	const cap = random ? LOTTERY_BATCH_MAX : maxBatch;
	const valid =
		Number.isInteger(amountValue) &&
		amountValue > 0 &&
		amountValue <= cap &&
		(random || (Number.isInteger(start.value) && start.value > 0));
	const affordable = maxTicketPurchase(luckycoins, cap);
	const buyRow = () => {
		start.keep();
		onBuy(start.value, amountValue, start.forget);
	};
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>How many tickets to automatically buy?</DialogTitle>
					<DialogDescription>
						{random
							? `Buys random free ticket numbers, up to ${formatNumber(LOTTERY_BATCH_MAX)} at once. Every ticket has the same chance whatever its number.`
							: "Buys consecutive ticket numbers from the starting number you choose. Numbers someone else already owns are skipped."}
					</DialogDescription>
				</DialogHeader>
				<fieldset aria-label="Which numbers" className="flex flex-wrap gap-1">
					{MODES.map((m) => (
						<Button
							aria-pressed={mode === m.value}
							key={m.value}
							onClick={() => setMode(m.value)}
							size="sm"
							type="button"
							variant={mode === m.value ? "default" : "outline"}
						>
							{m.label}
						</Button>
					))}
				</fieldset>
				<div className="grid gap-3 sm:grid-cols-2">
					<div className="space-y-1.5">
						<Label htmlFor="autobuy-amount">Number of tickets</Label>
						<Input
							id="autobuy-amount"
							inputMode="numeric"
							onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
							placeholder="100"
							value={amount}
						/>
					</div>
					{random ? null : (
						<div className="space-y-1.5">
							<Label htmlFor="autobuy-start">Starting ticket number</Label>
							<Input
								id="autobuy-start"
								inputMode="numeric"
								onChange={(e) =>
									start.setText(e.target.value.replace(/\D/g, ""))
								}
								placeholder={String(defaultStart)}
								value={start.text}
							/>
						</div>
					)}
				</div>
				<QuickAmounts
					chips={TICKET_CHIPS}
					label="Number of tickets"
					max={affordable}
					onChange={(n) => setAmount(String(n))}
					value={amountValue}
				/>
				<DialogFooter>
					<Button
						busy={pending}
						disabled={!valid}
						onClick={() => (random ? onRandom(amountValue) : buyRow())}
					>
						{valid ? (
							<>
								{`Buy ${countLabel(amountValue, random ? "random ticket" : "ticket", random ? "random tickets" : "tickets")} for `}
								<CurrencyAmount amount={amountValue} currency="luckycoins" />
							</>
						) : (
							"Buy"
						)}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/**
 * The random auto buy request. Its result shows in the window every bulk job
 * has (#1721); until that opens, the toast keeps quiet about it.
 */
export function useRandomTickets(
	lotteryId: string | undefined,
	done: () => void
) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const keys = useAttemptKeys();
	return useMutation({
		mutationFn: (count: number) =>
			sendAttempt(keys, { count, lotteryId }, (init) =>
				api.post<LotteryBatchResult>(
					`/api/casino/lottery/${lotteryId}/tickets/random`,
					{ count },
					init
				)
			),
		onError: (error) => {
			toast.error(error.message);
			// Without an answer the tickets can be bought all the same.
			queryClient.invalidateQueries({ queryKey: LOTTERY_KEY });
			invalidateMe();
		},
		onMutate: () => holdBulkJob("lottery"),
		onSettled: () => releaseBulkJob("lottery"),
		onSuccess: ({ jobId }) => {
			done();
			queryClient.invalidateQueries({ queryKey: LOTTERY_KEY });
			invalidateMe();
			openBulkResult(jobId);
		},
	});
}
