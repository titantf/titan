"use client";

import { COIN_STAKE_MAX } from "@hype/contracts/coinflip";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { FieldError } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { QuickAmounts } from "@/components/casino/quick-stake-bar";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { useMe } from "@/hooks/use-me";
import { wholeAmount } from "@/lib/whole-amount";

const CHIPS = [5, 10, 25, 50, 100];
const DIGITS = String(COIN_STAKE_MAX).length;

/** The player's Lucky Coins, and where they come from when there are none. */
function Balance({ coins }: { coins: number }) {
	return (
		<p className="flex flex-wrap items-center gap-x-1.5 text-muted-foreground text-sm">
			You have <CurrencyAmount amount={coins} currency="luckycoins" />
			{coins === 0 ? (
				<Link className="underline" href={"/docs/economy#lucky-coins" as Route}>
					How to earn them
				</Link>
			) : null}
		</p>
	);
}

/**
 * The window that asks for a player's Lucky Coins, for a coinflip or the
 * Super Jackpot. With `fixed` the amount is set by the game (joining a flip)
 * and only shown. `actions` get the amount, or null while it can't be played.
 */
export function CoinStakeDialog({
	actions,
	description,
	fixed,
	hint,
	onOpenChange,
	open,
	title,
}: {
	actions: (coins: number | null) => ReactNode;
	description: ReactNode;
	fixed?: number;
	/** A line under the amount, for the amount picked so far. */
	hint?: (coins: number) => ReactNode;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	title: string;
}) {
	const me = useMe();
	const balance = me.data?.balances.luckycoins ?? 0;
	const [text, setText] = useState("");
	const coins = fixed ?? (Number(text) || 0);
	const max = Math.min(balance, COIN_STAKE_MAX);
	const short = coins > balance;
	const tooMany = coins > COIN_STAKE_MAX;
	const playable = coins >= 1 && !short && !tooMany;
	return (
		<Dialog
			onOpenChange={(next) => {
				if (!next) {
					setText("");
				}
				onOpenChange(next);
			}}
			open={open}
		>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>{description}</DialogDescription>
				</DialogHeader>
				<div className="space-y-3">
					{fixed === undefined ? (
						<>
							<div className="space-y-1.5">
								<Label htmlFor="coin-stake">Lucky coins</Label>
								<Input
									aria-describedby={short ? "coin-stake-error" : undefined}
									aria-invalid={short || tooMany}
									autoComplete="off"
									id="coin-stake"
									inputMode="numeric"
									onChange={(e) => setText(wholeAmount(e.target.value, DIGITS))}
									placeholder="10"
									value={text}
								/>
							</div>
							<QuickAmounts
								chips={CHIPS}
								label="Lucky coins"
								max={max}
								onChange={(n) => setText(String(n))}
								value={coins}
							/>
						</>
					) : (
						<CurrencyAmount
							amount={fixed}
							className="font-mono font-semibold text-2xl"
							currency="luckycoins"
						/>
					)}
					<Balance coins={balance} />
					{short ? (
						<FieldError id="coin-stake-error">
							You don't have enough lucky coins.
						</FieldError>
					) : null}
					{tooMany && !short ? (
						<FieldError>
							{`At most ${COIN_STAKE_MAX.toLocaleString("en-US")} lucky coins.`}
						</FieldError>
					) : null}
					{playable && hint ? hint(coins) : null}
				</div>
				<DialogFooter>{actions(playable ? coins : null)}</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
