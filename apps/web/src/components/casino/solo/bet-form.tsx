"use client";

import type { SoloGame, SoloTable } from "@hype/contracts/solo-rules";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { type FormEvent, type ReactNode, useState } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { toast } from "@/lib/toast";
import { ChipRow } from "../tables/titan-chip";
import { showBoard } from "./show-board";
import { readCoins, SOLO_CHIPS } from "./solo-state";

const LIMIT_TOAST = "solo-limit";

/** Typed coins stay while the table does; another table has other limits. */
export function useStake(game: SoloGame, table: SoloTable) {
	const first = String(SOLO_CHIPS[game][table][1] ?? 10);
	const [typed, setTyped] = useState({ table, text: first });
	return {
		setText: (text: string) => setTyped({ table, text }),
		text: typed.table === table ? typed.text : first,
	};
}

/** One row of buttons, of which one is on. */
export function ChoiceRow({
	choices,
	disabled = false,
	label,
	onChoose,
	value,
}: {
	choices: readonly { name?: string; text: string; value: string }[];
	disabled?: boolean;
	label: string;
	onChoose: (value: string) => void;
	value: string;
}) {
	return (
		<ToggleGroup
			aria-label={label}
			className="w-full"
			disabled={disabled}
			onValueChange={(pressed) => {
				const [next] = pressed as string[];
				if (next) {
					onChoose(next);
				}
			}}
			spacing={1}
			value={[value]}
		>
			{choices.map((choice) => (
				<ToggleGroupItem
					aria-label={choice.name}
					className="h-10 min-w-0 flex-1 bg-tint px-1 font-semibold tabular-nums hover:bg-tint-strong aria-pressed:bg-brand aria-pressed:text-brand-foreground"
					key={choice.value}
					value={choice.value}
				>
					{choice.text}
				</ToggleGroupItem>
			))}
		</ToggleGroup>
	);
}

/** A field with its name over it, as wide as the row allows. */
export function BetField({
	id,
	invalid = false,
	label,
	mode,
	onText,
	text,
}: {
	id: string;
	invalid?: boolean;
	label: string;
	mode: "decimal" | "numeric";
	onText: (text: string) => void;
	text: string;
}) {
	return (
		<label className="min-w-0 flex-1 space-y-1" htmlFor={id}>
			<span className="block truncate px-1 text-muted-foreground text-xs">
				{label}
			</span>
			<Input
				aria-invalid={invalid}
				autoComplete="off"
				className="h-10 tabular-nums"
				id={id}
				inputMode={mode}
				maxLength={7}
				onChange={(event) => onText(event.target.value)}
				value={text}
			/>
		</label>
	);
}

/** One fact of the line under the form: "Chance 48.6%". */
export function Fact({
	children,
	label,
}: {
	children: ReactNode;
	label: string;
}) {
	return (
		<span className="whitespace-nowrap">
			{label}{" "}
			<span className="font-semibold text-foreground tabular-nums">
				{children}
			</span>
		</span>
	);
}

/** The bet of one round: the choice of the game, the coins and the button. */
export function SoloBetForm({
	balance,
	busy,
	button,
	choice,
	facts,
	field,
	game,
	locked,
	onCoins,
	stake,
	table,
}: {
	balance: number | null;
	busy: boolean;
	/** What the button says. */
	button: string;
	/** The game's own row of buttons. */
	choice: ReactNode;
	/** What the bet can bring, on the line with the balance. */
	facts: ReactNode;
	/** The game's own field, beside the coins. */
	field?: ReactNode;
	game: SoloGame;
	locked: boolean;
	/** With coins the table takes. */
	onCoins: (coins: number) => void;
	stake: ReturnType<typeof useStake>;
	table: SoloTable;
}) {
	const submit = (event: FormEvent) => {
		event.preventDefault();
		if (busy || locked) {
			return;
		}
		const bet = readCoins({ balance, game, table, text: stake.text });
		if (bet.error === null) {
			showBoard();
			onCoins(bet.coins);
		} else {
			toast.error(bet.error, { id: LIMIT_TOAST });
		}
	};
	return (
		<form className="space-y-2" onSubmit={submit}>
			{choice}
			<ChipRow
				chips={SOLO_CHIPS[game][table]}
				label="Bet"
				onPick={(coins) => stake.setText(String(coins))}
				picked={stake.text.trim()}
			/>
			<div className="flex items-end gap-2">
				<BetField
					id="solo-coins"
					label="Lucky coins"
					mode="numeric"
					onText={stake.setText}
					text={stake.text}
				/>
				{field}
				<Button
					busy={busy}
					className="h-10 min-w-24 px-4"
					disabled={locked}
					size="lg"
					type="submit"
				>
					{button}
				</Button>
			</div>
			<p className="flex flex-wrap gap-x-3 gap-y-0.5 px-1 text-muted-foreground text-xs">
				{balance === null ? null : (
					<Fact label="You have">
						<CurrencyAmount amount={balance} currency="luckycoins" />
					</Fact>
				)}
				{facts}
			</p>
		</form>
	);
}
