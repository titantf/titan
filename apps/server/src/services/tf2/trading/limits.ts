// The size caps of the contract, asserted again by the services, so a caller
// that skips the request schema still cannot store more than the board
// allows. Each cap's number lives in @hype/contracts/tf2-trading.

import { invalidInput } from "./errors";

/** At most `max` entries in a list field. */
export function assertMaxItems(
	items: readonly unknown[],
	max: number,
	path: string
): void {
	if (items.length > max) {
		throw invalidInput(`At most ${max} entries are allowed here`, path);
	}
}

/** At most `max` characters in a text field. */
export function assertMaxLength(text: string, max: number, path: string): void {
	if (text.length > max) {
		throw invalidInput(`At most ${max} characters are allowed here`, path);
	}
}
