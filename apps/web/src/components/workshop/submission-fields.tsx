"use client";

// The fields the workshop submission form is built from.
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { OptionSelect } from "@hype/ui/components/option-select";
import type { ReactNode } from "react";
import { withCurrency } from "@/components/core/currency-amount";
import { PictureField } from "@/components/core/picture-field";
import type { FormState, SetField } from "./submission-form-state";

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
	const update = (index: number, key: keyof T, value: string) =>
		onChange(rows.map((r, j) => (j === index ? { ...r, [key]: value } : r)));
	return (
		<>
			{rows.map((row, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: positional rows without identity
				<div className={`grid gap-2 ${gridClass}`} key={i}>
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
								onChange={(address) => update(i, col.key, address)}
								preview={false}
								required
								{...field}
							/>
						) : (
							<Input
								key={col.key}
								maxLength={col.maxLength}
								onChange={(e) => update(i, col.key, e.target.value)}
								{...field}
							/>
						);
					})}
					<Button
						aria-label="Remove row"
						onClick={() => onChange(rows.filter((_, j) => j !== i))}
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
