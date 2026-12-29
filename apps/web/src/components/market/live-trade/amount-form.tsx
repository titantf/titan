"use client";

import type { ViewerAction } from "@hype/contracts/live-trade-rules";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useState } from "react";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { CreditsIcon, GemsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { useFormErrors } from "@/hooks/use-form-errors";
import { countLabel, formatCredits } from "@/lib/format";
import { parseCents } from "./table-view";
import type { TradeBalance } from "./types";

const DIGITS_ONLY = /^\d*$/;

/** The field text of an amount on the table: empty for zero. */
const asText = (amount: number, unit: number) => {
	if (amount <= 0) {
		return "";
	}
	return unit === 1 ? String(amount) : (amount / unit).toFixed(2);
};

/**
 * Credits and gems the viewer puts on the table. One "Update" for both:
 * every change clears Ready, so it should not fire on each key press.
 */
export function AmountForm({
	balance,
	canEdit,
	credits,
	gems,
	onAction,
}: {
	balance: TradeBalance;
	canEdit: boolean;
	/** On the table now, in cents. */
	credits: number;
	gems: number;
	onAction: (action: ViewerAction) => void;
}) {
	const form = useFormErrors();
	const [creditsText, setCreditsText] = useState(asText(credits, 100));
	const [gemsText, setGemsText] = useState(asText(gems, 1));
	// The table changed (an Update, or a reset): show what is on it now.
	const [onTable, setOnTable] = useState({ credits, gems });
	if (onTable.credits !== credits || onTable.gems !== gems) {
		setOnTable({ credits, gems });
		setCreditsText(asText(credits, 100));
		setGemsText(asText(gems, 1));
	}
	const cents = parseCents(creditsText);
	const gemCount = DIGITS_ONLY.test(gemsText.trim())
		? Number(gemsText.trim() || 0)
		: null;

	const check = () => {
		let creditsError: string | null = null;
		if (cents === null) {
			creditsError = "Enter an amount like 2.50.";
		} else if (cents > balance.credits) {
			creditsError = `You have ${formatCredits(balance.credits, { unit: true })}.`;
		}
		let gemsError: string | null = null;
		if (gemCount === null) {
			gemsError = "Enter a whole number.";
		} else if (gemCount > balance.gems) {
			gemsError = `You have ${countLabel(balance.gems, "gem")}.`;
		}
		return { "trade-credits": creditsError, "trade-gems": gemsError };
	};
	const submit = () => {
		if (cents !== null && cents !== credits) {
			onAction({ amount: cents, type: "set_credits" });
		}
		if (gemCount !== null && gemCount !== gems) {
			onAction({ amount: gemCount, type: "set_gems" });
		}
	};

	return (
		<form
			className="flex flex-wrap items-start gap-x-4 gap-y-3 border-t px-3 py-3 sm:px-4"
			noValidate
			onSubmit={form.onSubmit(submit, check)}
		>
			<div className="min-w-0 flex-1 space-y-1">
				<Label className="text-xs" htmlFor="trade-credits">
					<CreditsIcon />
					Credits ($)
				</Label>
				<Input
					{...form.invalid("trade-credits")}
					disabled={!canEdit || balance.credits <= 0}
					id="trade-credits"
					inputMode="decimal"
					onChange={(e) => {
						setCreditsText(e.target.value);
						form.clear("trade-credits");
					}}
					placeholder="0.00"
					value={creditsText}
				/>
				{form.error("trade-credits") ?? (
					<p className="text-muted-foreground text-xs">
						You have <Credits cents={balance.credits} />.
					</p>
				)}
			</div>
			<div className="min-w-0 flex-1 space-y-1">
				<Label className="text-xs" htmlFor="trade-gems">
					<GemsIcon />
					Gems
				</Label>
				<Input
					{...form.invalid("trade-gems")}
					disabled={!canEdit || balance.gems <= 0}
					id="trade-gems"
					inputMode="numeric"
					onChange={(e) => {
						setGemsText(e.target.value);
						form.clear("trade-gems");
					}}
					placeholder="0"
					value={gemsText}
				/>
				{form.error("trade-gems") ?? (
					<p className="text-muted-foreground text-xs">
						You have <CurrencyAmount amount={balance.gems} currency="gems" />.
					</p>
				)}
			</div>
			<Button
				className="mt-5"
				disabled={!canEdit}
				type="submit"
				variant="outline"
			>
				Update
			</Button>
		</form>
	);
}
