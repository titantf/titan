/**
 * What a field for a whole number keeps of what is typed or pasted. The point
 * stays and what comes after it goes, so "1.50" is 1 and never 150.
 */
export function wholeAmount(text: string, maxDigits?: number): string {
	const [whole = "", decimals] = text.split(".", 2);
	const digits = whole.replace(/\D/g, "").slice(0, maxDigits);
	return decimals === undefined ? digits : `${digits}.`;
}
