"use client";

import type { BingoRound } from "@hype/contracts/bingo";
import { BINGO_CARD_COINS, BINGO_MAX_CARDS } from "@hype/contracts/bingo-rules";
import { Button } from "@hype/ui/components/button";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import Link from "next/link";
import { useState } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { useMe } from "@/hooks/use-me";
import { TableBar } from "../tables/slip-bar";
import { useTimeUp } from "../tables/use-round-clock";
import { orderOf, useBuyCards } from "./use-bingo";

const COUNTS = Array.from({ length: BINGO_MAX_CARDS }, (_, i) => i + 1);

function OrderText({
	balance,
	coins,
	withFree,
}: {
	balance: number;
	coins: number;
	withFree: boolean;
}) {
	if (coins === 0) {
		return "Your first card is free.";
	}
	if (coins > balance) {
		return (
			<>
				That costs <CurrencyAmount amount={coins} currency="luckycoins" />. You
				have <CurrencyAmount amount={balance} currency="luckycoins" />.
			</>
		);
	}
	return (
		<>
			<CurrencyAmount amount={coins} currency="luckycoins" />
			{withFree ? ", your first card is free" : ""}
		</>
	);
}

/** Pick how many cards to play with, 1 to 5. */
export function BingoBuy({
	clockOffset,
	held,
	round,
}: {
	clockOffset: number;
	/** Cards the player has in this draw. */
	held: number;
	round: BingoRound;
}) {
	const me = useMe();
	const [picked, setPicked] = useState<number | null>(null);
	const buy = useBuyCards(() => setPicked(null));
	const over = useTimeUp(round.startsAt, clockOffset);

	if (round.phase === "draw" || over) {
		return held > 0 ? null : (
			<TableBar still>
				<p className="p-1.5 text-muted-foreground text-sm" role="status">
					This draw is running. You can get cards for the next one when it is
					over.
				</p>
			</TableBar>
		);
	}
	if (held >= BINGO_MAX_CARDS) {
		return null;
	}

	const total = Math.max(picked ?? held + 1, held + 1);
	const { cards, coins, withFree } = orderOf(held, total);
	const balance = me.data?.balances.luckycoins ?? 0;
	const signedIn = Boolean(me.data);
	const what = cards === 1 ? "card" : `${cards} cards`;
	return (
		<TableBar still>
			<ToggleGroup
				aria-label="Cards to play with"
				className="w-full"
				onValueChange={(value) => {
					const [next] = value as string[];
					if (next) {
						setPicked(Number(next));
					}
				}}
				spacing={1}
				value={[String(total)]}
			>
				{COUNTS.map((count) => (
					<ToggleGroupItem
						aria-label={count === 1 ? "1 card" : `${count} cards`}
						className="h-10 flex-1 bg-tint font-semibold tabular-nums hover:bg-tint-strong aria-pressed:bg-brand aria-pressed:text-brand-foreground"
						disabled={count <= held || buy.isPending}
						key={count}
						value={String(count)}
					>
						{count}
					</ToggleGroupItem>
				))}
			</ToggleGroup>
			<div className="flex min-h-10 items-center gap-2 pl-1.5">
				<p className="min-w-0 flex-1 text-muted-foreground text-sm">
					{signedIn ? (
						<OrderText balance={balance} coins={coins} withFree={withFree} />
					) : (
						`One free card in every draw, more for ${BINGO_CARD_COINS} lucky coins each.`
					)}
				</p>
				{signedIn ? (
					<Button
						busy={buy.isPending}
						className="h-10 px-4"
						disabled={coins > balance}
						onClick={() => buy.mutate({ cards, held, round: round.number })}
						size="lg"
					>
						{coins === 0 ? "Get my free card" : `Get ${what}`}
					</Button>
				) : (
					<Button
						className="h-10 px-4"
						nativeButton={false}
						render={<Link href="/login" />}
						size="lg"
					>
						Sign in to play
					</Button>
				)}
			</div>
		</TableBar>
	);
}
