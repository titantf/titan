"use client";

import type { ListOption } from "@hype/contracts/list-options";
import { Button } from "@hype/ui/components/button";
import { NativeSelect } from "@hype/ui/components/native-select";
import { cn } from "@hype/ui/lib/utils";
import { XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useId } from "react";

import { useListUrl } from "./list-url";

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
}: {
	label: string;
	param: string;
	options: readonly ListOption[];
	/** The value the page is showing (already checked against `options`). */
	value: string;
	clearValue: string;
	/** A first choice with the value "", e.g. "All statuses". */
	allLabel?: string;
}) {
	const { pending, update } = useListUrl();
	const id = useId();
	return (
		<div className="flex min-w-0 items-center gap-2 text-sm">
			<label className="shrink-0 text-muted-foreground" htmlFor={id}>
				{label}
			</label>
			<NativeSelect
				aria-busy={pending}
				className="min-w-32"
				id={id}
				name={param}
				onChange={(e) =>
					update({
						[param]: e.target.value === clearValue ? null : e.target.value,
					})
				}
				value={value}
			>
				{allLabel ? <option value="">{allLabel}</option> : null}
				{options.map((o) => (
					<option key={o.value} value={o.value}>
						{o.label}
					</option>
				))}
			</NativeSelect>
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
			label="Sort"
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
}: {
	label: string;
	param: string;
	options: readonly ListOption<V>[];
	/** The active value, or "" for none. */
	value: V | "";
	allLabel: string;
}) {
	return (
		<ParamSelect
			allLabel={allLabel}
			clearValue=""
			label={label}
			options={options}
			param={param}
			value={value}
		/>
	);
}

/** Clears the search and the given filter params; hidden when none is set. */
export function ClearListFilters({
	params: keys,
	searchParam = "q",
}: {
	params: readonly string[];
	searchParam?: string;
}) {
	const { params, update } = useListUrl();
	const all = [searchParam, ...keys];
	if (!all.some((k) => params.get(k))) {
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
 * phones), filters and sort follow and wrap under it on small screens.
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
	return (
		<div
			className={cn(
				"flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center",
				className
			)}
		>
			{search ? (
				<div className="min-w-0 md:max-w-xl md:flex-1">{search}</div>
			) : null}
			{children ? (
				<div className="flex flex-wrap items-center gap-2">{children}</div>
			) : null}
		</div>
	);
}
