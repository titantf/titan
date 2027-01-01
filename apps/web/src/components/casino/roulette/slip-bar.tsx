"use client";

import {
	type RouletteStake,
	type RouletteTable,
	rouletteTotal,
} from "@hype/contracts/roulette-rules";
import { useState } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { HELD_WORDS, SlipRow, TableBar } from "../tables/slip-bar";
import { ChipRow } from "../tables/titan-chip";
import { ROULETTE_CHIPS } from "./board";

/** What is in the bar's second row on the left. */
function SlipText({
	held,
	placed,
	waiting,
}: {
	held: boolean;
	placed: number;
	waiting: number;
}) {
	if (held) {
		return HELD_WORDS;
	}
	if (waiting > 0) {
		return (
			<>
				<CurrencyAmount amount={waiting} currency="luckycoins" /> to place
			</>
		);
	}
	if (placed > 0) {
		return (
			<>
				<CurrencyAmount amount={placed} currency="luckycoins" /> on the board
			</>
		);
	}
	return "Pick a chip and tap the board.";
}

/**
 * The chips and the slip under the board, kept in reach while they are used. Nothing is paid until
 * "Place bets".
 */
export function SlipBar({
	busy,
	chip,
	held,
	locked,
	onChip,
	onClear,
	onPlace,
	onRepeat,
	onUndo,
	placed,
	signedIn,
	slip,
	table,
}: {
	busy: boolean;
	chip: number;
	/** The slip got no answer: it can be sent again or dropped, not changed. */
	held: boolean;
	locked: boolean;
	onChip: (chip: number) => void;
	onClear: () => void;
	onPlace: () => void;
	/** Null when there is no earlier bet to repeat. */
	onRepeat: (() => void) | null;
	onUndo: () => void;
	placed: number;
	signedIn: boolean;
	slip: readonly RouletteStake[];
	table: RouletteTable;
}) {
	const waiting = rouletteTotal(slip);
	// The bar comes along once there is something to place, or a chip is picked:
	// before that it would only cover numbers of the board.
	const [chose, setChose] = useState(false);
	return (
		<TableBar atEnd still={waiting === 0 && !chose}>
			<ChipRow
				chips={ROULETTE_CHIPS[table]}
				label="Chip"
				onPick={(next) => {
					setChose(true);
					onChip(next);
				}}
				picked={String(chip)}
			/>
			<SlipRow
				busy={busy}
				filled={waiting > 0}
				held={held}
				locked={locked}
				onClear={onClear}
				onPlace={onPlace}
				onRepeat={onRepeat}
				onUndo={onUndo}
				placeLabel="Place bets"
				signedIn={signedIn}
			>
				<SlipText held={held} placed={placed} waiting={waiting} />
			</SlipRow>
		</TableBar>
	);
}
