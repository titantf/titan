"use client";

import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@hype/ui/components/select";

/** The select value that means "no filter". */
export const ANY = "any";

/**
 * A filter select whose first item clears the filter (`ANY`), followed by
 * the given options.
 */
export function AnySelect({
	anyLabel,
	className,
	label,
	onChange,
	options,
	value,
}: {
	anyLabel: string;
	className: string;
	/** Accessible name of the trigger. */
	label: string;
	onChange: (value: string) => void;
	options: readonly { label: string; value: string }[];
	value: string;
}) {
	return (
		<Select onValueChange={(v) => onChange(String(v))} value={value}>
			<SelectTrigger aria-label={label} className={className}>
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				<SelectItem value={ANY}>{anyLabel}</SelectItem>
				{options.map((o) => (
					<SelectItem key={o.value} value={o.value}>
						{o.label}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}
