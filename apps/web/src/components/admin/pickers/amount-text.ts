// What the amount box of a picker shows (unit-tested in amount-text.test.ts).

export interface AmountPreset {
	label: string;
	value: string;
}

/**
 * A preset shows on its chip, not in the box, unless staff typed it there:
 * "1" may be the start of "15", so the box must keep it.
 */
export function amountBoxText(
	value: string,
	typed: string,
	presets: readonly AmountPreset[]
): string {
	return typed === value || !presets.some((p) => p.value === value)
		? value
		: "";
}
