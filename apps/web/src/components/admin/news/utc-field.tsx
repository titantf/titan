"use client";

import { Button } from "@hype/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import type { ReactNode } from "react";

import { formatUtcDateTime, fromViewerInput, toUtcInputValue } from "@/lib/utc";
import { zonePlace } from "@/lib/zone";

export interface QuickTime {
	/** What a screen reader hears: "Set From to now". */
	hint: string;
	label: string;
	/** The new field value (`YYYY-MM-DDTHH:mm`, on the field's clock). */
	value: () => string;
}

/**
 * A date and time staff type on their own clock (#1476): the label names
 * `zone`, and quick buttons fill in common choices. `showUtc` adds the UTC
 * time under the field, for dates the site prints in UTC. `invalid` and
 * `error` come from `useFormErrors`.
 */
export function ZonedDateTimeField({
	error,
	id,
	invalid,
	label,
	onChange,
	quick,
	showUtc = false,
	value,
	zone,
}: {
	error: ReactNode;
	id: string;
	invalid: { "aria-describedby"?: string; "aria-invalid"?: true };
	label: string;
	onChange: (value: string) => void;
	quick: QuickTime[];
	showUtc?: boolean;
	value: string;
	/** The zone `value` is typed in ("Asia/Singapore"). */
	zone: string;
}) {
	const iso = showUtc ? fromViewerInput(value, zone) : null;
	return (
		<Field>
			<FieldLabel htmlFor={id}>
				{label} ({zonePlace(zone)})
			</FieldLabel>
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
			{iso && toUtcInputValue(iso) !== value ? (
				<FieldDescription>{formatUtcDateTime(iso)}</FieldDescription>
			) : null}
			{error}
		</Field>
	);
}
