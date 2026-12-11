"use client";

import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import type { ReactNode } from "react";

import { formatViewerDateTime, fromUtcInputValue } from "@/lib/utc";

export interface QuickTime {
	/** What a screen reader hears: "Set From to now". */
	hint: string;
	label: string;
	/** The new field value (`YYYY-MM-DDTHH:mm`, UTC). */
	value: () => string;
}

/**
 * A date and time staff enter in UTC: the label says so, the viewer's own
 * clock is shown under the field, and quick buttons fill in common choices.
 * `invalid` and `error` come from `useFormErrors`.
 */
export function UtcDateTimeField({
	error,
	id,
	invalid,
	label,
	onChange,
	quick,
	value,
}: {
	error: ReactNode;
	id: string;
	invalid: { "aria-describedby"?: string; "aria-invalid"?: true };
	label: string;
	onChange: (value: string) => void;
	quick: QuickTime[];
	value: string;
}) {
	const iso = fromUtcInputValue(value);
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label} (UTC)</FieldLabel>
			<Input
				className="tabular-nums"
				id={id}
				onChange={(e) => onChange(e.target.value)}
				required
				type="datetime-local"
				value={value}
				{...invalid}
			/>
			<div className="flex flex-wrap gap-1.5">
				{quick.map((q) => (
					<Button
						aria-label={q.hint}
						key={q.label}
						onClick={() => onChange(q.value())}
						size="xs"
						type="button"
						variant="secondary"
					>
						{q.label}
					</Button>
				))}
			</div>
			{iso ? (
				<FieldDescription suppressHydrationWarning>
					Your time: {formatViewerDateTime(iso)}
				</FieldDescription>
			) : null}
			{error}
		</Field>
	);
}
