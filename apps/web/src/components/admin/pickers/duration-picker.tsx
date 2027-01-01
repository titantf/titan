"use client";

import { Input } from "@hype/ui/components/input";
import { useId } from "react";

import { FilterChips } from "@/components/admin/kit/controls";
import { formatViewerDate } from "@/lib/utc";

import {
	DURATION_PRESETS,
	type DurationChoice,
	dateInputValue,
	describeDuration,
	MAX_DURATION_SECONDS,
} from "./duration";

const DATE = "date";

/**
 * How long something lasts: 1 day, 1 week, 1 month, never, or a date
 * (to the end of that day). Never raw seconds.
 */
export function DurationPicker({
	label,
	value,
	onChange,
}: {
	label: string;
	value: DurationChoice;
	onChange: (value: DurationChoice) => void;
}) {
	const id = useId();
	const now = new Date();
	const isDate = value.startsWith("date:");
	const tomorrow = new Date(now.getTime() + 86_400_000);
	const last = new Date(now.getTime() + (MAX_DURATION_SECONDS - 86_400) * 1000);
	return (
		<fieldset className="min-w-0 space-y-1.5">
			<legend className="mb-1.5 font-medium text-sm">{label}</legend>
			<FilterChips
				className="md:flex-wrap"
				label={label}
				onChange={(next: string) =>
					onChange(
						next === DATE
							? `date:${dateInputValue(new Date(now.getTime() + 14 * 86_400_000))}`
							: (next as DurationChoice)
					)
				}
				options={[
					...DURATION_PRESETS.map((p) => ({ label: p.label, value: p.id })),
					{ label: "Pick a date", value: DATE },
				]}
				value={isDate ? DATE : value}
			/>
			{isDate ? (
				<div className="flex items-center gap-2">
					<label
						className="shrink-0 text-muted-foreground text-xs"
						htmlFor={id}
					>
						Ends after
					</label>
					<Input
						className="w-44 tabular-nums"
						id={id}
						max={dateInputValue(last)}
						min={dateInputValue(tomorrow)}
						// Empty while a part of the date is being typed: still a date.
						onChange={(e) => onChange(`date:${e.target.value}`)}
						type="date"
						value={value.slice("date:".length)}
					/>
				</div>
			) : null}
			<p className="text-muted-foreground text-xs">
				{describeDuration(value, now, formatViewerDate)}
			</p>
		</fieldset>
	);
}
