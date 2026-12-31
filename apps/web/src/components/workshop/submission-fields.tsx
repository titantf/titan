"use client";

// The fields the workshop submission form is built from.
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { OptionSelect } from "@hype/ui/components/option-select";
import type { UseQueryResult } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { withCurrency } from "@/components/core/currency-amount";
import { PictureField } from "@/components/core/picture-field";
import { firstLoadError, QueryError } from "@/components/site/query-state";
import type { FormState, SetField } from "./submission-form-state";
import type { WorkshopFilters, WorkshopType } from "./types";

export interface SectionProps {
	form: FormState;
	set: SetField;
}

export function Field({
	label,
	htmlFor,
	children,
	hint,
}: {
	label: string;
	htmlFor?: string;
	children: ReactNode;
	hint?: ReactNode;
}) {
	return (
		<div className="grid gap-2">
			<Label htmlFor={htmlFor}>{label}</Label>
			{children}
			{hint ? (
				<p className="text-muted-foreground text-xs">{withCurrency(hint)}</p>
			) : null}
		</div>
	);
}

export function TextField({
	id,
	value,
	onChange,
	type = "text",
	required,
	maxLength,
}: {
	id: string;
	maxLength?: number;
	value: string;
	onChange: (v: string) => void;
	type?: "text" | "url";
	required?: boolean;
}) {
	return (
		<Input
			id={id}
			maxLength={maxLength}
			onChange={(e) => onChange(e.target.value)}
			placeholder={type === "url" ? "https://…" : undefined}
			required={required}
			type={type}
			value={value}
		/>
	);
}

export function Choice({
	id,
	value,
	options,
	onChange,
	placeholder,
	disabled,
	label = (o) => o,
	colorOf,
	required,
}: {
	/** A dot in this colour before each option (a rarity). */
	colorOf?: (option: string) => string;
	id: string;
	value: string;
	options: readonly string[];
	onChange: (v: string) => void;
	placeholder?: string;
	disabled?: boolean;
	/** What an option reads as (an item type's player-facing name). */
	label?: (option: string) => string;
	required?: boolean;
}) {
	return (
		<OptionSelect
			disabled={disabled}
			id={id}
			onValueChange={onChange}
			options={options.map((o) => ({
				label: label(o),
				mark: colorOf ? { color: colorOf(o) } : undefined,
				value: o,
			}))}
			placeholder={placeholder}
			required={required}
			value={value}
		/>
	);
}

/** Says that the item and map types to pick from did not load, with a Retry. */
export function TypesError({
	filters,
	type,
}: {
	filters: UseQueryResult<WorkshopFilters>;
	type: WorkshopType;
}) {
	const error = firstLoadError(filters);
	if (!error || (type !== "Item" && type !== "Map")) {
		return null;
	}
	return (
		<QueryError
			className="bg-tint"
			error={error}
			onRetry={filters.refetch}
			title={`Couldn't load the ${type.toLowerCase()} types`}
		/>
	);
}

export function MultiCheck({
	options,
	value,
	onChange,
	empty,
}: {
	options: readonly string[];
	value: string[];
	onChange: (v: string[]) => void;
	empty?: string;
}) {
	if (options.length === 0) {
		return <p className="text-muted-foreground text-xs">{empty}</p>;
	}
	return (
		<div className="flex flex-wrap gap-x-4 gap-y-2">
			{options.map((o) => (
				<Label className="flex items-center gap-2 font-normal" key={o}>
					<Checkbox
						checked={value.includes(o)}
						onCheckedChange={(c) =>
							onChange(c ? [...value, o] : value.filter((x) => x !== o))
						}
					/>
					{o}
				</Label>
			))}
		</div>
	);
}

/** A name for each row. One that was removed never comes back. */
interface RowNames {
	ids: number[];
	next: number;
}

const named = ({ ids, next }: RowNames, count: number): RowNames => ({
	ids: Array.from({ length: count }, (_, i) => ids[i] ?? next + i),
	next: next + count,
});

/** Repeater of rows with text inputs (screenshots, weapon stats). */
export function RowsEditor<T extends Record<string, string>>({
	rows,
	onChange,
	columns,
	blank,
	addLabel,
	gridClass,
	max = Number.POSITIVE_INFINITY,
}: {
	rows: T[];
	onChange: (rows: T[]) => void;
	columns: {
		key: keyof T & string;
		maxLength?: number;
		/** A picture: upload it or give its link. The row needs one. */
		picture?: boolean;
		placeholder: string;
	}[];
	blank: T;
	addLabel: string;
	gridClass: string;
	/** The most rows it takes. */
	max?: number;
}) {
	const [names, setNames] = useState(() =>
		named({ ids: [], next: 0 }, rows.length)
	);
	if (names.ids.length !== rows.length) {
		setNames(named(names, rows.length));
	}
	const { ids } = names;
	// A picture can arrive long after it was picked: rows were typed in, added
	// or removed since, so it goes to its row by name, or nowhere.
	const latest = useRef({ ids, rows });
	useEffect(() => {
		latest.current = { ids, rows };
	}, [ids, rows]);
	const update = (id: number | undefined, key: keyof T, value: string) => {
		const now = latest.current;
		const index = id === undefined ? -1 : now.ids.indexOf(id);
		if (index === -1) {
			return;
		}
		const next = now.rows.map((r, j) =>
			j === index ? { ...r, [key]: value } : r
		);
		latest.current = { ids: now.ids, rows: next };
		onChange(next);
	};
	const remove = (index: number) => {
		setNames({ ...names, ids: ids.filter((_, j) => j !== index) });
		onChange(rows.filter((_, j) => j !== index));
	};
	return (
		<>
			{rows.map((row, i) => (
				<div className={`grid gap-2 ${gridClass}`} key={ids[i]}>
					{columns.map((col) => {
						const field = {
							"aria-label": `${col.placeholder} (row ${i + 1})`,
							placeholder: col.placeholder,
							value: row[col.key],
						};
						return col.picture ? (
							<PictureField
								compact
								key={col.key}
								onChange={(address) => update(ids[i], col.key, address)}
								preview={false}
								required
								{...field}
							/>
						) : (
							<Input
								key={col.key}
								maxLength={col.maxLength}
								onChange={(e) => update(ids[i], col.key, e.target.value)}
								{...field}
							/>
						);
					})}
					<Button
						aria-label="Remove row"
						onClick={() => remove(i)}
						size="icon"
						type="button"
						variant="ghost"
					>
						×
					</Button>
				</div>
			))}
			{rows.length < max ? (
				<Button
					className="w-fit"
					onClick={() => onChange([...rows, { ...blank }])}
					size="sm"
					type="button"
					variant="outline"
				>
					{addLabel}
				</Button>
			) : (
				<p className="text-muted-foreground text-xs">
					You can add up to {max}.
				</p>
			)}
		</>
	);
}
