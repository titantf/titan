import { POKER_LIMITS, type PokerTable } from "@hype/contracts/poker-rules";
import { Button } from "@hype/ui/components/button";
import { Slider } from "@hype/ui/components/slider";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { errorMessage } from "@/lib/api-client";
import { HELD_WORDS } from "../tables/slip-bar";
import { TurnPart } from "../tables/turn-part";
import { buyInRange, buyInSteps, type CoinRange, slideTo } from "./table-state";

/** Why the player cannot bring coins to this table. */
function TooFew({ table }: { table: PokerTable }) {
	const { min } = POKER_LIMITS[table];
	return (
		<p className="px-1.5 text-sm">
			You need at least <CurrencyAmount amount={min} currency="luckycoins" /> on
			this table, and you have fewer.{" "}
			<Link
				className="underline underline-offset-2"
				href={"/docs/economy#lucky-coins" as Route}
			>
				How to get lucky coins
			</Link>
		</p>
	);
}

function CoinPicker({
	coins,
	locked,
	onCoins,
	range,
	step,
}: {
	coins: number;
	locked: boolean;
	onCoins: (coins: number) => void;
	range: CoinRange;
	step: number;
}) {
	return (
		<>
			<div className="flex gap-1">
				{buyInSteps(range).map((amount) => (
					<Button
						aria-pressed={coins === amount}
						className="h-10 min-w-0 flex-1 px-1 aria-pressed:bg-brand aria-pressed:text-brand-foreground"
						disabled={locked}
						key={amount}
						onClick={() => onCoins(amount)}
						variant="outline"
					>
						<CurrencyAmount amount={amount} currency="luckycoins" />
					</Button>
				))}
			</div>
			{range.max > range.min ? (
				<Slider
					className="px-1.5 py-3"
					disabled={locked}
					max={range.max}
					min={range.min}
					onValueChange={(next) => {
						const [value = range.min] = Array.isArray(next) ? next : [next];
						onCoins(slideTo(value, range, step));
					}}
					step={step}
					thumbLabel="Lucky coins to bring to the table"
					value={[coins]}
				/>
			) : null}
		</>
	);
}

/**
 * How many coins to bring to the table: to sit down, or to top up. A refusal
 * stays here in words, for example when another account of the same connection
 * already sits at the table.
 */
export function BuyInPanel({
	balance,
	busy,
	error,
	held,
	onCancel,
	onSend,
	sendLabel,
	stack = 0,
	table,
	title,
}: {
	/** Null while it is not known. */
	balance: number | null;
	busy: boolean;
	/** Why the server said no, or null. */
	error: Error | null;
	/** Coins that were sent and got no answer: only these can be sent again. */
	held?: number;
	onCancel: () => void;
	onSend: (coins: number) => void;
	sendLabel: string;
	/** What the player already has on the table. */
	stack?: number;
	table: PokerTable;
	title: string;
}) {
	const range = buyInRange(table, balance, stack);
	const [picked, setPicked] = useState<number | null>(null);
	const { big, max } = POKER_LIMITS[table];
	const usual = stack > 0 ? max : max / 2;
	const fresh = range ? slideTo(picked ?? usual, range, 1) : 0;
	// The stack may already hold them: the range is another one then (#6528).
	const coins = held ?? fresh;
	const waits = held !== undefined;
	return (
		<TurnPart asked label={title}>
			<p className="px-1.5 font-medium">{title}</p>
			{waits ? (
				<p className="px-1.5 text-muted-foreground text-sm">{HELD_WORDS}</p>
			) : null}
			{range && !waits ? (
				<CoinPicker
					coins={coins}
					locked={busy}
					onCoins={setPicked}
					range={range}
					step={big}
				/>
			) : null}
			{range || waits ? null : <TooFew table={table} />}
			{error ? (
				<p className="px-1.5 text-destructive text-sm" role="alert">
					{errorMessage(error)}
				</p>
			) : null}
			<div className="flex gap-2">
				<Button
					className="h-12 min-w-0 flex-1"
					disabled={busy}
					onClick={onCancel}
					size="lg"
					variant="secondary"
				>
					Cancel
				</Button>
				{range || waits ? (
					<Button
						busy={busy}
						className="h-12 min-w-0 flex-2"
						disabled={busy}
						onClick={() => onSend(coins)}
						size="lg"
					>
						{sendLabel} <CurrencyAmount amount={coins} currency="luckycoins" />
					</Button>
				) : null}
			</div>
		</TurnPart>
	);
}
