"use client";

import type { ListOption } from "@hype/contracts/list-options";
import { Button } from "@hype/ui/components/button";
import { OptionSelect } from "@hype/ui/components/option-select";
import { cn } from "@hype/ui/lib/utils";
import { XIcon } from "lucide-react";
import { createContext, type ReactNode, useContext, useId } from "react";

import { useListUrl } from "./list-url";
import { RememberedReset, useIsRemembered } from "./remembered-list";

/**
 * True inside a phone's filter sheet: each select puts its label above and
 * takes the full width (ListFilters sets it).
 */
export const StackedFields = createContext(false);

/**
 * A labelled select whose value lives in one URL param. Picking `clearValue`
 * (the default order, or "All ...") removes the param, so the plain page link
 * stays clean.
 */
function ParamSelect({
	label,
	param,
	options,
	value,
	clearValue,
	allLabel,
	clears = [],
	needed = [],
}: {
	label: string;
	param: string;
	options: readonly ListOption[];
	/** The value the page is showing (already checked against `options`). */
	value: string;
	clearValue: string;
	/** A first choice with the value "", e.g. "All statuses". */
	allLabel?: string;
	/** Params that a new choice takes out: they belong to the old one. */
	clears?: readonly string[];
	/** Params that say nothing without a choice here. */
	needed?: readonly string[];
}) {
	const { pending, update } = useListUrl();
	const id = useId();
	const stacked = useContext(StackedFields);
	return (
		<div
			className={cn(
				"flex min-w-0 gap-2 text-sm",
				stacked ? "flex-col" : "items-center"
			)}
		>
			<label className="shrink-0 text-muted-foreground" htmlFor={id}>
				{label}
			</label>
			<OptionSelect
				aria-busy={pending}
				className={stacked ? "w-full" : "min-w-32"}
				id={id}
				name={param}
				onValueChange={(next) => {
					const isCleared = next === clearValue;
					const gone = isCleared ? [...clears, ...needed] : clears;
					update({
						...Object.fromEntries(gone.map((key) => [key, null])),
						[param]: isCleared ? null : next,
					});
				}}
				options={[
					...(allLabel ? [{ label: allLabel, value: "" }] : []),
					...options,
				]}
				value={value}
			/>
		</div>
	);
}

/** Order of a list (`?sort=` unless `param` says otherwise). */
export function ListSort<V extends string>({
	options,
	value,
	defaultValue,
	param = "sort",
}: {
	options: readonly ListOption<V>[];
	value: V;
	defaultValue: V;
	param?: string;
}) {
	return (
		<ParamSelect
			clearValue={defaultValue}
			label="Sort by"
			options={options}
			param={param}
			value={value}
		/>
	);
}

/** One filter of a list (`?<param>=`), with an "All ..." choice that clears it. */
export function ListFilter<V extends string>({
	label,
	param,
	options,
	value,
	allLabel,
	clears,
	needed,
}: {
	label: string;
	param: string;
	options: readonly ListOption<V>[];
	/** The active value, or "" for none. */
	value: V | "";
	allLabel: string;
	/** Params that a new choice takes out, such as the mission of the old map. */
	clears?: readonly string[];
	/** Params that go with this one, such as an order only a mission has. */
	needed?: readonly string[];
}) {
	return (
		<ParamSelect
			allLabel={allLabel}
			clears={clears}
			clearValue=""
			label={label}
			needed={needed}
			options={options}
			param={param}
			value={value}
		/>
	);
}

/**
 * Clears the search and the given filter params; hidden when none is set, and
 * in a RememberedList, whose Reset does it.
 */
export function ClearListFilters({
	params: keys,
	searchParam = "q",
}: {
	params: readonly string[];
	searchParam?: string;
}) {
	const { params, update } = useListUrl();
	const remembered = useIsRemembered();
	const all = [searchParam, ...keys];
	if (remembered || !all.some((k) => params.get(k))) {
		return null;
	}
	return (
		<Button
			onClick={() => update(Object.fromEntries(all.map((k) => [k, null])))}
			size="sm"
			variant="ghost"
		>
			<XIcon className="size-4" />
			Clear
		</Button>
	);
}

/**
 * The row above a list: the search box takes the free width (full width on
 * phones), filters and sort follow and wrap under it when they do not fit.
 */
export function ListToolbar({
	search,
	children,
	className,
}: {
	search?: ReactNode;
	/** Filters, sort and a clear button. */
	children?: ReactNode;
	className?: string;
}) {
	const remembered = useIsRemembered();
	return (
		<div
			className={cn(
				"flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center",
				className
			)}
		>
			{search ? (
				<div className="min-w-0 md:min-w-64 md:max-w-xl md:flex-1">
					{search}
				</div>
			) : null}
			{children || remembered ? (
				<div className="flex flex-wrap items-center gap-2">
					{children}
					<RememberedReset />
				</div>
			) : null}
		</div>
	);
}
