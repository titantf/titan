"use client";

import { CREDITS_FOR_GEMS_MESSAGE } from "@hype/contracts/market-limits";
import { Input } from "@hype/ui/components/input";

import { CreditsIcon, GemsIcon } from "@/components/core/currency-icon";
import { LabeledField } from "@/components/core/labeled-field";
import { useT } from "@/i18n/provider";
import { formatCredits, formatNumber } from "@/lib/format";

import type { SideDraft } from "./offer-draft";

const NON_DIGITS = /\D/g;

// The two fields share the width of a phone, so "max $1,234.56" is not cut.
const FIELD = "min-w-0 flex-1 sm:flex-none";
const INPUT = "h-7 sm:w-32";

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
	const t = useT();
	return (
		<div className="flex flex-wrap items-end gap-3 border-b p-2">
			<div className={FIELD}>
				<LabeledField
					id="trade-credits"
					label={
						<>
							<CreditsIcon className="size-3.5" />
							{mine ? t("Your credits ($)") : t("Their credits ($)")}
						</>
					}
				>
					{(id) => (
						<Input
							className={INPUT}
							disabled={!canCredits}
							id={id}
							inputMode="decimal"
							min="0"
							onChange={(e) => onAmount("credits", e.target.value)}
							placeholder={
								maxCredits === undefined
									? "0.00"
									: t("max {price}", { price: formatCredits(maxCredits) })
							}
							step="0.01"
							type="number"
							value={side.credits}
						/>
					)}
				</LabeledField>
			</div>
			<div className={FIELD}>
				<LabeledField
					id="trade-gems"
					label={
						<>
							<GemsIcon className="size-3.5" />
							{mine ? t("Your gems") : t("Their gems")}
						</>
					}
				>
					{(id) => (
						<Input
							className={INPUT}
							disabled={!canGems}
							id={id}
							inputMode="numeric"
							onChange={(e) =>
								onAmount("gems", e.target.value.replace(NON_DIGITS, ""))
							}
							placeholder={
								maxGems === undefined
									? "0"
									: t("max {maxGems}", { maxGems: formatNumber(maxGems) })
							}
							value={side.gems}
						/>
					)}
				</LabeledField>
			</div>
			{locked ? (
				<p className="w-full text-muted-foreground text-xs">
					{t(CREDITS_FOR_GEMS_MESSAGE)}
				</p>
			) : null}
		</div>
	);
}
