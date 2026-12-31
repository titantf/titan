"use client";

import type { CrashSeat } from "@hype/contracts/crash";
import {
	type CrashTable,
	crashPayout,
	crashText,
} from "@hype/contracts/crash-rules";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import Link from "next/link";
import { type FormEvent, useState } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { toast } from "@/lib/toast";
import { ROULETTE_CHIPS } from "../roulette/board";
import { TableBar } from "../tables/slip-bar";
import { ChipRow } from "../tables/titan-chip";
import { parseMultiplier, readBet } from "./crash-state";

const LIMIT_TOAST = "crash-limit";
const LINE = "px-1.5 py-2 text-muted-foreground text-sm";

/** How many coins, and where to get out by itself. */
export function BetForm({
	balance,
	busy,
	flying,
	locked,
	onPlace,
	table,
}: {
	balance: number | null;
	busy: boolean;
	flying: boolean;
	locked: boolean;
	onPlace: (bet: { auto: number | null; coins: number }) => void;
	table: CrashTable;
}) {
	// The same tables and limits as roulette, so the same chips.
	const chips = ROULETTE_CHIPS[table];
	const [coinsText, setCoinsText] = useState(String(chips[1] ?? 1));
	const [autoText, setAutoText] = useState("");
	const submit = (event: FormEvent) => {
		event.preventDefault();
		const bet = readBet({ autoText, balance, coinsText, table });
		if (bet.error === null) {
			onPlace({ auto: bet.auto, coins: bet.coins });
		} else {
			toast.error(bet.error, { id: LIMIT_TOAST });
		}
	};
	return (
		<form className="space-y-2" onSubmit={submit}>
			<ChipRow
				chips={chips}
				label="Bet"
				onPick={(next) => setCoinsText(String(next))}
				picked={coinsText.trim()}
			/>
			<div className="flex items-end gap-2">
				<label className="min-w-0 flex-1 space-y-1" htmlFor="crash-coins">
					<span className="block truncate px-1 text-muted-foreground text-xs">
						Lucky coins
					</span>
					<Input
						autoComplete="off"
						className="h-10 tabular-nums"
						id="crash-coins"
						inputMode="numeric"
						maxLength={7}
						onChange={(event) => setCoinsText(event.target.value)}
						value={coinsText}
					/>
				</label>
				<label className="min-w-0 flex-1 space-y-1" htmlFor="crash-auto">
					<span className="block truncate px-1 text-muted-foreground text-xs">
						Cash out at
					</span>
					<Input
						aria-invalid={
							autoText.trim() !== "" && parseMultiplier(autoText) === null
						}
						autoComplete="off"
						className="h-10 tabular-nums"
						id="crash-auto"
						inputMode="decimal"
						maxLength={7}
						onChange={(event) => setAutoText(event.target.value)}
						placeholder="By hand"
						value={autoText}
					/>
				</label>
				<Button
					busy={busy}
					className="h-10 px-4"
					disabled={locked}
					size="lg"
					type="submit"
				>
					Place bet
				</Button>
			</div>
			{flying ? (
				<p className="px-1 text-muted-foreground text-xs">
					This round is running. You can bet again after the crash.
				</p>
			) : null}
		</form>
	);
}

/** The bet in this round: waiting, running with a button, or out. */
export function MyBet({
	busy,
	flying,
	multiplier,
	onCashOut,
	seat,
}: {
	busy: boolean;
	flying: boolean;
	/** On this screen; the server's clock decides. */
	multiplier: number;
	onCashOut: () => void;
	seat: CrashSeat;
}) {
	const { auto, cashout, coins } = seat;
	if (cashout !== null) {
		return (
			<p className={LINE} role="status">
				You cashed out at {crashText(cashout)} and get{" "}
				<CurrencyAmount amount={seat.payout} currency="luckycoins" />.
			</p>
		);
	}
	if (!flying) {
		return (
			<p className={LINE} role="status">
				You are in with <CurrencyAmount amount={coins} currency="luckycoins" />
				{auto === null
					? ". Cash out by hand once the round runs."
					: `. You cash out at ${crashText(auto)}, or earlier by hand.`}
			</p>
		);
	}
	if (auto !== null && multiplier >= auto) {
		// The screen may be past the crash, so this waits for the server.
		return (
			<p className={LINE} role="status">
				Checking your cash-out at {crashText(auto)}.
			</p>
		);
	}
	return (
		<Button
			busy={busy}
			className="h-14 w-full text-base"
			onClick={onCashOut}
			size="lg"
		>
			Cash out{" "}
			<CurrencyAmount
				amount={crashPayout(coins, multiplier)}
				currency="luckycoins"
			/>
		</Button>
	);
}

export function SignInBar() {
	return (
		<TableBar>
			<div className="flex items-center gap-2 pl-1.5">
				<p className="min-w-0 flex-1 text-muted-foreground text-sm">
					Sign in to bet lucky coins.
				</p>
				<Button
					className="h-10 px-4"
					nativeButton={false}
					render={<Link href="/login" />}
					size="lg"
				>
					Sign in to play
				</Button>
			</div>
		</TableBar>
	);
}
