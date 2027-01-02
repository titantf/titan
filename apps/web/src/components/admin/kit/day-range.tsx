"use client";

import { Button } from "@hype/ui/components/button";
import { useId } from "react";

import { DateField } from "@/components/core/date-field";
import { useZonePlace } from "@/hooks/use-viewer-zone";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A day from the address; "" when it is none. */
export const dayOf = (value: string): string =>
	DAY_RE.test(value) ? value : "";

/** Two day fields of a filter bar ("" is open), on the viewer's clock. */
export function DayRange({
	from,
	label,
	onChange,
	to,
}: {
	from: string;
	/** Before the first field: "Written from". */
	label: string;
	onChange: (patch: { from?: string; to?: string }) => void;
	to: string;
}) {
	const id = useId();
	const place = useZonePlace();
	return (
		<>
			<label
				className="flex items-center gap-2 text-muted-foreground text-sm max-sm:flex-1 max-sm:basis-32 max-sm:flex-col max-sm:items-start max-sm:gap-1"
				htmlFor={`from-${id}`}
			>
				{label}
				<DateField
					className="w-40 max-sm:w-full"
					id={`from-${id}`}
					inputClassName="h-9 text-foreground"
					kind="date"
					max={to || undefined}
					onChange={(typed) => onChange({ from: typed })}
					value={from}
				/>
			</label>
			<label
				className="flex items-center gap-2 text-muted-foreground text-sm max-sm:flex-1 max-sm:basis-32 max-sm:flex-col max-sm:items-start max-sm:gap-1"
				htmlFor={`to-${id}`}
			>
				to
				<DateField
					className="w-40 max-sm:w-full"
					id={`to-${id}`}
					inputClassName="h-9 text-foreground"
					kind="date"
					min={from || undefined}
					onChange={(typed) => onChange({ to: typed })}
					value={to}
				/>
			</label>
			<span className="text-muted-foreground text-xs">Days in {place}</span>
			{from || to ? (
				<Button
					onClick={() => onChange({ from: "", to: "" })}
					size="sm"
					variant="ghost"
				>
					Clear dates
				</Button>
			) : null}
		</>
	);
}
