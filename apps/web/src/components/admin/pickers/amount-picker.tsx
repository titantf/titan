"use client";

import { Input } from "@hype/ui/components/input";
import { useId, useState } from "react";

import { FilterChips } from "@/components/admin/kit/controls";

import { type AmountPreset, amountBoxText } from "./amount-text";

/**
 * An amount picked from presets (chips) or typed in the box beside them.
 * `value` is the text as typed; the caller parses it.
 */
export function AmountPicker({
	label,
	presets,
	value,
	onChange,
	prefix,
	otherLabel = "Other",
	decimal = false,
}: {
	label: string;
	presets: readonly AmountPreset[];
	value: string;
	onChange: (value: string) => void;
	/** Shown in the box before the number ("$"). */
	prefix?: string;
	otherLabel?: string;
	/** Allows cents (credits, money). */
	decimal?: boolean;
}) {
	const id = useId();
	const [typed, setTyped] = useState("");
	return (
		<fieldset className="min-w-0 space-y-1.5">
			<legend className="mb-1.5 font-medium text-sm">{label}</legend>
			<FilterChips
				className="md:flex-wrap"
				label={label}
				onChange={onChange}
				options={presets}
				value={value}
			/>
			<div className="flex items-center gap-2">
				<label className="shrink-0 text-muted-foreground text-xs" htmlFor={id}>
					{otherLabel}
				</label>
				<div className="relative w-36">
					{prefix ? (
						<span
							aria-hidden
							className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground text-sm"
						>
							{prefix}
						</span>
					) : null}
					<Input
						className={prefix ? "pl-7 tabular-nums" : "tabular-nums"}
						id={id}
						inputMode={decimal ? "decimal" : "numeric"}
						onChange={(e) => {
							setTyped(e.target.value);
							onChange(e.target.value);
						}}
						value={amountBoxText(value, typed, presets)}
					/>
				</div>
			</div>
		</fieldset>
	);
}
