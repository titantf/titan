"use client";

import { OptionSelect } from "@hype/ui/components/option-select";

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
	/** Accessible name of the trigger, and the title of its drawer. */
	label: string;
	onChange: (value: string) => void;
	options: readonly { label: string; value: string }[];
	value: string;
}) {
	return (
		<OptionSelect
			aria-label={label}
			className={className}
			onValueChange={onChange}
			options={[{ label: anyLabel, value: ANY }, ...options]}
			value={value}
		/>
	);
}
