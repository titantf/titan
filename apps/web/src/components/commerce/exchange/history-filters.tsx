"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { NativeSelect } from "@hype/ui/components/native-select";
import { cn } from "@hype/ui/lib/utils";
import { useEffect, useState } from "react";

import {
	CURRENCY_LABELS,
	isLedgerCurrency,
	isLedgerGroup,
	LEDGER_CURRENCIES,
	LEDGER_GROUP_LABELS,
	LEDGER_GROUPS,
} from "./ledger-format";
import type { LedgerCurrency, LedgerGroup } from "./types";

/** The filters as they arrive in the page URL. */
export interface HistoryParams {
	currency?: string;
	from?: string;
	kind?: string;
	to?: string;
	/** `items` for the item rows; anything else is the currencies. */
	view?: string;
}

export interface HistoryFilters {
	currency: LedgerCurrency | "";
	/** ISO date-time, or "" for no bound. */
	from: string;
	kind: LedgerGroup | "";
	to: string;
}

const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** A URL value to an ISO date-time: a day is that local day's start or end. */
export function toIso(
	value: string | undefined,
	edge: "start" | "end"
): string {
	if (!value) {
		return "";
	}
	const date = DAY_ONLY.test(value)
		? new Date(`${value}T${edge === "start" ? "00:00:00.000" : "23:59:59.999"}`)
		: new Date(value);
	return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

/** ISO date-time to the `yyyy-mm-dd` an `<input type="date">` shows (local day). */
function toDayInput(iso: string): string {
	if (!iso) {
		return "";
	}
	const d = new Date(iso);
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const readFilters = (initial: HistoryParams): HistoryFilters => ({
	currency: isLedgerCurrency(initial.currency) ? initial.currency : "",
	from: toIso(initial.from, "start"),
	kind: isLedgerGroup(initial.kind) ? initial.kind : "",
	to: toIso(initial.to, "end"),
});

export const queryOf = (f: HistoryFilters) => ({
	currency: f.currency || undefined,
	from: f.from || undefined,
	kind: f.kind || undefined,
	to: f.to || undefined,
});

export const NO_FILTERS: HistoryFilters = {
	currency: "",
	from: "",
	kind: "",
	to: "",
};

function CurrencyField({
	value,
	onChange,
}: {
	value: LedgerCurrency | "";
	onChange: (currency: LedgerCurrency | "") => void;
}) {
	return (
		<div className="space-y-1">
			<Label htmlFor="history-currency">Currency</Label>
			<NativeSelect
				id="history-currency"
				onChange={(e) =>
					onChange(isLedgerCurrency(e.target.value) ? e.target.value : "")
				}
				value={value}
			>
				<option value="">All currencies</option>
				{LEDGER_CURRENCIES.map((c) => (
					<option key={c} value={c}>
						{CURRENCY_LABELS[c]}
					</option>
				))}
			</NativeSelect>
		</div>
	);
}

/**
 * Currency, kind and date fields of a ledger page. The item rows have no
 * currency and fewer kinds: `kinds` and `currencies={false}`.
 */
export function HistoryFilterForm({
	currencies = true,
	filters,
	invalidRange,
	kinds = LEDGER_GROUPS,
	onChange,
}: {
	currencies?: boolean;
	filters: HistoryFilters;
	invalidRange: boolean;
	kinds?: readonly LedgerGroup[];
	onChange: (patch: Partial<HistoryFilters>) => void;
}) {
	// The date fields show the viewer's local day, which the server cannot
	// know: they are filled after mount so the first render matches the HTML.
	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);
	const filtered = Boolean(
		(currencies && filters.currency) ||
			filters.kind ||
			filters.from ||
			filters.to
	);
	// Without the currency, the kind takes the first row on phones.
	const kindField = currencies
		? "space-y-1"
		: "col-span-2 space-y-1 md:col-span-1";
	return (
		<form
			className={cn(
				"mb-4 grid grid-cols-2 gap-3 rounded-xl bg-card p-4 md:items-end",
				currencies
					? "md:grid-cols-[1fr_1fr_1fr_1fr_auto]"
					: "md:grid-cols-[1fr_1fr_1fr_auto]"
			)}
			onSubmit={(e) => e.preventDefault()}
		>
			{currencies ? (
				<CurrencyField
					onChange={(currency) => onChange({ currency })}
					value={filters.currency}
				/>
			) : null}
			<div className={kindField}>
				<Label htmlFor="history-kind">Kind</Label>
				<NativeSelect
					id="history-kind"
					onChange={(e) =>
						onChange({
							kind: isLedgerGroup(e.target.value) ? e.target.value : "",
						})
					}
					value={filters.kind}
				>
					<option value="">All kinds</option>
					{kinds.map((g) => (
						<option key={g} value={g}>
							{LEDGER_GROUP_LABELS[g]}
						</option>
					))}
				</NativeSelect>
			</div>
			<div className="space-y-1">
				<Label htmlFor="history-from">From</Label>
				<Input
					id="history-from"
					onChange={(e) => onChange({ from: toIso(e.target.value, "start") })}
					type="date"
					value={mounted ? toDayInput(filters.from) : ""}
				/>
			</div>
			<div className="space-y-1">
				<Label htmlFor="history-to">To</Label>
				<Input
					aria-describedby={invalidRange ? "history-range-error" : undefined}
					aria-invalid={invalidRange || undefined}
					id="history-to"
					onChange={(e) => onChange({ to: toIso(e.target.value, "end") })}
					type="date"
					value={mounted ? toDayInput(filters.to) : ""}
				/>
			</div>
			<Button
				className="col-span-2 md:col-span-1"
				disabled={!filtered}
				onClick={() => onChange(NO_FILTERS)}
				type="button"
				variant="ghost"
			>
				Clear filters
			</Button>
			{invalidRange ? (
				<p
					className="col-span-full text-destructive text-sm"
					id="history-range-error"
					role="alert"
				>
					The start date is after the end date.
				</p>
			) : null}
		</form>
	);
}
