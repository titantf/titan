"use client";

import {
	RHYTHM_MAX_COINS,
	RHYTHM_MIN_COINS,
} from "@hype/contracts/rhythm-rules";
import { Button } from "@hype/ui/components/button";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { useMe } from "@/hooks/use-me";
import { TableBar } from "../tables/slip-bar";
import { payingText } from "./words";

const STAKES = [RHYTHM_MIN_COINS, 5, 10, 25, RHYTHM_MAX_COINS];
export const FIRST_STAKE = 5;

/**
 * The bar under the stage: how many coins to put in, practice, and play. Before
 * the first round it is `first`: it stands above the stage, so it does not lie on
 * what a round pays.
 */
export function RhythmStart({
	busy,
	coins,
	first,
	onCoins,
	onPlay,
	onPractice,
	paying,
}: {
	/** What is on its way to the server. */
	busy: "play" | "practice" | null;
	coins: number;
	first: boolean;
	onCoins: (coins: number) => void;
	onPlay: () => void;
	onPractice: () => void;
	paying: number;
}) {
	const me = useMe();
	const balance = me.data?.balances.luckycoins ?? 0;
	const short = coins > balance;
	if (!me.data) {
		return (
			<TableBar atEnd className={cn(first && "order-first")} still={first}>
				<div className="flex min-h-10 items-center gap-2 pl-1.5">
					<p className="min-w-0 flex-1 text-muted-foreground text-sm">
						Sign in for free practice, or to play with lucky coins.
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
	return (
		<TableBar atEnd className={cn(first && "order-first")} still={first}>
			<ToggleGroup
				aria-label="Lucky coins to put in"
				className="w-full"
				onValueChange={(value) => {
					const [next] = value as string[];
					if (next) {
						onCoins(Number(next));
					}
				}}
				spacing={1}
				value={[String(coins)]}
			>
				{STAKES.map((stake) => (
					<ToggleGroupItem
						aria-label={stake === 1 ? "1 lucky coin" : `${stake} lucky coins`}
						className="h-10 flex-1 bg-tint font-semibold tabular-nums hover:bg-tint-strong aria-pressed:bg-brand aria-pressed:text-brand-foreground"
						disabled={busy !== null}
						key={stake}
						value={String(stake)}
					>
						{stake}
					</ToggleGroupItem>
				))}
			</ToggleGroup>
			<div className="flex flex-wrap items-center gap-2 pl-1.5">
				<p className="min-w-0 basis-full text-muted-foreground text-sm sm:flex-1 sm:basis-48">
					{short ? (
						<>
							You have <CurrencyAmount amount={balance} currency="luckycoins" />
							. Practice is free.
						</>
					) : (
						payingText(paying)
					)}
				</p>
				<Button
					busy={busy === "practice"}
					className="h-10 flex-1 px-4 sm:flex-none"
					disabled={busy !== null}
					onClick={onPractice}
					size="lg"
					variant="secondary"
				>
					Practice
				</Button>
				<Button
					busy={busy === "play"}
					className="h-10 flex-1 px-4 sm:flex-none"
					disabled={short || busy !== null}
					onClick={onPlay}
					size="lg"
				>
					Play for {coins}
				</Button>
			</div>
		</TableBar>
	);
}
