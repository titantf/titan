"use client";

import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { cn } from "@hype/ui/lib/utils";

import { chipText } from "../roulette/board";
import "./titan-chip.css";

/** What a chip can be worth; six colours take turns, so a row has no two alike. */
const STEPS = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000];
const TONES = ["steel", "red", "blue", "green", "violet", "black"];

/** The colour of the biggest chip that fits in the amount. */
function chipTone(coins: number): string | undefined {
	const step = STEPS.findLastIndex((worth) => worth <= coins);
	return TONES[Math.max(0, step) % TONES.length];
}

/**
 * A chip with its amount, the same at every coin table. For the eye only: the
 * button around it says the amount in words.
 */
export function TitanChip({
	className,
	coins,
	large = false,
	lit = false,
}: {
	className?: string;
	coins: number;
	/** The size in the bar, to pick a bet. */
	large?: boolean;
	/** Picked, or not placed yet. */
	lit?: boolean;
}) {
	return (
		<span
			className={cn("titan-chip", large && "titan-chip-large", className)}
			data-lit={lit || undefined}
			data-tone={chipTone(coins)}
		>
			{chipText(coins)}
		</span>
	);
}

/** The chips of a table in a row, one of them picked. */
export function ChipRow({
	chips,
	label,
	onPick,
	picked,
}: {
	chips: readonly number[];
	label: string;
	onPick: (chip: number) => void;
	/** The amount as text; one that is no chip picks none. */
	picked: string;
}) {
	return (
		<ToggleGroup
			aria-label={label}
			className="w-full"
			onValueChange={(value) => {
				const [next] = value as string[];
				if (next) {
					onPick(Number(next));
				}
			}}
			spacing={1}
			value={[picked]}
		>
			{chips.map((coins) => (
				<ToggleGroupItem
					aria-label={`${coins} lucky coins`}
					className="h-12 min-w-0 flex-1 px-0 hover:bg-tint aria-pressed:bg-transparent"
					key={coins}
					value={String(coins)}
				>
					<TitanChip coins={coins} large lit={picked === String(coins)} />
				</ToggleGroupItem>
			))}
		</ToggleGroup>
	);
}
