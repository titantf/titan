"use client";

import { CREDITS_FOR_GEMS_MESSAGE } from "@hype/contracts/market-limits";
import { Input } from "@hype/ui/components/input";

import { LabeledField } from "@/components/core/labeled-field";
import { formatCredits } from "@/lib/format";

import type { SideDraft } from "./offer-draft";

const NON_DIGITS = /\D/gu;

/** Credits and gems of the side whose inventory tab is open. */
export function OfferCurrencyInputs({
	mine,
	side,
	onAmount,
	canCredits,
	canGems,
	locked = false,
	maxCredits,
	maxGems,
}: {
	canCredits: boolean;
	canGems: boolean;
	/** An input is off because credits never buy gems (the other side's amount). */
	locked?: boolean;
	/** The viewer's balance (only on their own side). */
	maxCredits?: number;
	maxGems?: number;
	mine: boolean;
	onAmount: (kind: "credits" | "gems", value: string) => void;
	side: SideDraft;
}) {
	return (
		<div className="flex flex-wrap items-end gap-3 border-b p-2">
			<LabeledField
				id="trade-credits"
				label={mine ? "Your credits ($)" : "Their credits ($)"}
			>
				{(id) => (
					<Input
						className="h-7 w-32"
						disabled={!canCredits}
						id={id}
						inputMode="decimal"
						min="0"
						onChange={(e) => onAmount("credits", e.target.value)}
						placeholder={
							maxCredits === undefined
								? "0.00"
								: `max ${formatCredits(maxCredits)}`
						}
						step="0.01"
						type="number"
						value={side.credits}
					/>
				)}
			</LabeledField>
			<LabeledField id="trade-gems" label={mine ? "Your gems" : "Their gems"}>
				{(id) => (
					<Input
						className="h-7 w-32"
						disabled={!canGems}
						id={id}
						inputMode="numeric"
						onChange={(e) =>
							onAmount("gems", e.target.value.replace(NON_DIGITS, ""))
						}
						placeholder={maxGems === undefined ? "0" : `max ${maxGems}`}
						value={side.gems}
					/>
				)}
			</LabeledField>
			{locked ? (
				<p className="text-muted-foreground w-full text-xs">
					{CREDITS_FOR_GEMS_MESSAGE}
				</p>
			) : null}
		</div>
	);
}
