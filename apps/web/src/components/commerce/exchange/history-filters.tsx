"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { OptionSelect } from "@hype/ui/components/option-select";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { useEffect, useId, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { addDays } from "@/components/events/utils";
import { FiltersButton } from "@/components/site/filters-button";
import { useViewerZone } from "@/hooks/use-viewer-zone";
import { fromViewerInput } from "@/lib/utc";
import { viewerZone, zoneOffset } from "@/lib/zone";

import {
	CURRENCY_LABELS,
	isLedgerCurrency,
	isLedgerGroup,
	LEDGER_CURRENCIES,
	LEDGER_GROUP_LABELS,
	LEDGER_GROUPS,
} from "./ledger-format";
import type { LedgerCurrency, LedgerGroup } from "./types";

/* The phone's filter sheet is a chunk of its own, loaded on first open. */
const FilterSheet = dynamic(
	() => import("@/components/site/filter-sheet").then((m) => m.FilterSheet),
	{ ssr: false }
);

/** The filters as they arrive in the page URL. */
export interface HistoryParams {
	currency?: string;
	from?: string;
	kind?: string;
	to?: string;
}

export interface HistoryFilters {
	currency: LedgerCurrency | "";
	/** ISO date-time, or "" for no bound. */
	from: string;
	kind: LedgerGroup | "";
	to: string;
}

const MINUTE_MS = 60_000;
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** The first or last moment of a day in `zone`; "" for a day that is not one. */
function dayEdge(day: string, edge: "start" | "end", zone: string): string {
	const noon = fromViewerInput(`${day}T12:00`, zone);
	if (!noon) {
		return "";
	}
	const at =
		edge === "start"
			? addDays(new Date(noon), 0, zone)
			: new Date(addDays(new Date(noon), 1, zone).getTime() - 1);
	return at.toISOString();
}

/**
 * A URL value to an ISO date-time: a day is its start or end in the viewer's
 * zone, the one the rows show their times in.
 */
export function toIso(
	value: string | undefined,
	edge: "start" | "end",
	zone = viewerZone()
): string {
	if (!value) {
		return "";
	}
	if (DAY_ONLY.test(value)) {
		return dayEdge(value, edge, zone);
	}
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

/** ISO date-time to the `yyyy-mm-dd` of a date field: its day in `zone`. */
export function toDayInput(iso: string, zone: string): string {
	if (!iso) {
		return "";
	}
	const ms = Date.parse(iso);
	// The wall time of the zone, written as UTC.
	const wall = new Date(ms + zoneOffset(ms, zone) * MINUTE_MS);
	return wall.toISOString().slice(0, 10);
}

/** A day with a whole year: while one is typed, the year is 0002, 0020, 0202. */
const WHOLE_DAY = /^[1-9]\d{3}-\d{2}-\d{2}$/;

/**
 * What a date field says about its filter: that day, "" for no bound, or null
 * while the year is still being typed (#5857).
 */
export const dayTyped = (
	value: string,
	edge: "start" | "end"
): string | null =>
	value === "" || WHOLE_DAY.test(value) ? toIso(value, edge) : null;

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
	id,
	value,
	onChange,
}: {
	id: string;
	value: LedgerCurrency | "";
	onChange: (currency: LedgerCurrency | "") => void;
}) {
	return (
		<div className="space-y-1">
			<Label htmlFor={id}>Currency</Label>
			<OptionSelect
				id={id}
				onValueChange={(next) => onChange(isLedgerCurrency(next) ? next : "")}
				options={[
					{ label: "All currencies", value: "" },
					...LEDGER_CURRENCIES.map((c) => ({
						label: CURRENCY_LABELS[c],
						value: c,
					})),
				]}
				value={value}
			/>
		</div>
	);
}

/**
 * One end of the range. What is typed stays in the field as it is until the
 * player leaves it; the filter changes once the year is whole.
 */
function DayField({
	edge,
	error,
	id,
	label,
	onChange,
	value,
}: {
	edge: "start" | "end";
	/** The id of the error about this field, while there is one. */
	error?: string;
	id: string;
	label: string;
	onChange: (iso: string) => void;
	value: string;
}) {
	const [typed, setTyped] = useState<string | null>(null);
	return (
		<div className="space-y-1">
			<Label htmlFor={id}>{label}</Label>
			<Input
				aria-describedby={error}
				aria-invalid={error ? true : undefined}
				id={id}
				max="9999-12-31"
				onBlur={() => setTyped(null)}
				onChange={(e) => {
					setTyped(e.target.value);
					const day = dayTyped(e.target.value, edge);
					if (day !== null) {
						onChange(day);
					}
				}}
				type="date"
				value={typed ?? value}
			/>
		</div>
	);
}

interface FormProps {
	currencies?: boolean;
	filters: HistoryFilters;
	invalidRange: boolean;
	kinds?: readonly LedgerGroup[];
	onChange: (patch: Partial<HistoryFilters>) => void;
}

/** The currency, kind and date fields, in the form on a computer or in the phone's sheet. */
function Fields({
	currencies = true,
	filters,
	invalidRange,
	kinds = LEDGER_GROUPS,
	onChange,
	mounted,
}: FormProps & { mounted: boolean }) {
	const id = useId();
	const zone = useViewerZone();
	// Without the currency, the kind takes the first row on phones.
	const kindField = currencies
		? "space-y-1"
		: "col-span-2 space-y-1 md:col-span-1";
	return (
		<>
			{currencies ? (
				<CurrencyField
					id={`${id}-currency`}
					onChange={(currency) => onChange({ currency })}
					value={filters.currency}
				/>
			) : null}
			<div className={kindField}>
				<Label htmlFor={`${id}-kind`}>Kind</Label>
				<OptionSelect
					id={`${id}-kind`}
					onValueChange={(next) =>
						onChange({
							kind: isLedgerGroup(next) ? next : "",
						})
					}
					options={[
						{ label: "All kinds", value: "" },
						...kinds.map((g) => ({ label: LEDGER_GROUP_LABELS[g], value: g })),
					]}
					value={filters.kind}
				/>
			</div>
			<DayField
				edge="start"
				id={`${id}-from`}
				label="From"
				onChange={(from) => onChange({ from })}
				value={mounted ? toDayInput(filters.from, zone) : ""}
			/>
			<DayField
				edge="end"
				error={invalidRange ? `${id}-range-error` : undefined}
				id={`${id}-to`}
				label="To"
				onChange={(to) => onChange({ to })}
				value={mounted ? toDayInput(filters.to, zone) : ""}
			/>
			{invalidRange ? (
				<p
					className="order-last col-span-full text-destructive text-sm"
					id={`${id}-range-error`}
					role="alert"
				>
					The start date is after the end date.
				</p>
			) : null}
		</>
	);
}

/**
 * Currency, kind and date fields of a ledger page. The item rows have no
 * currency and fewer kinds: `kinds` and `currencies={false}`. On a phone
 * they open from a Filters button in the shared sheet from the bottom.
 */
export function HistoryFilterForm(props: FormProps) {
	const { currencies = true, filters, onChange } = props;
	// The date fields show the day in the viewer's zone, which the server
	// cannot know: they are filled after mount so the first render matches the
	// HTML.
	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);
	const [sheetOpen, setSheetOpen] = useState(false);
	const sheetMounted = useOpenedOnce(sheetOpen);
	const on = [
		currencies && filters.currency,
		filters.kind,
		filters.from,
		filters.to,
	].filter(Boolean).length;
	return (
		<>
			<FiltersButton
				active={on}
				className="mb-4 md:hidden"
				onClick={() => setSheetOpen(true)}
			/>
			<form
				className={cn(
					"mb-4 hidden gap-3 rounded-xl bg-card p-4 md:grid md:grid-cols-4 md:items-end",
					currencies
						? "lg:grid-cols-[1fr_1fr_1fr_1fr_auto]"
						: "lg:grid-cols-[1fr_1fr_1fr_auto]"
				)}
				onSubmit={(e) => e.preventDefault()}
			>
				<Fields {...props} mounted={mounted} />
				<Button
					disabled={on === 0}
					onClick={() => onChange(NO_FILTERS)}
					type="button"
					variant="ghost"
				>
					Clear filters
				</Button>
			</form>
			{sheetMounted ? (
				<FilterSheet
					canClear={on > 0}
					onClear={() => onChange(NO_FILTERS)}
					onOpenChange={setSheetOpen}
					open={sheetOpen}
					showLabel="Show entries"
				>
					<div className="grid grid-cols-2 gap-3 pb-2">
						<Fields {...props} mounted={mounted} />
					</div>
				</FilterSheet>
			) : null}
		</>
	);
}
