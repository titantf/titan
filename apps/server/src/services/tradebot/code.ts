// Order codes: "HYPE-XXXX-XXXX" from a 31-symbol alphabet without look-alikes
// (no 0/O, 1/I/L). 31^8 ≈ 8.5e11 combinations; the bot also requires the
// partner SteamID to match, so codes are not guessable credentials.
import { randomInt } from "node:crypto";

export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const GROUP = `[${CODE_ALPHABET}]{4}`;
/** Matches a code anywhere in free text (case-insensitive; dashes/spaces optional). */
export const CODE_IN_TEXT = new RegExp(
	`HYPE[\\s-]?(${GROUP})[\\s-]?(${GROUP})`,
	"giu"
);
const CANONICAL = new RegExp(`^HYPE-${GROUP}-${GROUP}$`, "u");

export function generateOrderCode(): string {
	let out = "";
	for (let i = 0; i < 8; i += 1) {
		out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
	}
	return `HYPE-${out.slice(0, 4)}-${out.slice(4)}`;
}

export const isOrderCode = (value: string): boolean => CANONICAL.test(value);

/** Every distinct code mentioned in a trade offer message, canonicalised. */
export function extractOrderCodes(text: string): string[] {
	const found = new Set<string>();
	for (const match of text.toUpperCase().matchAll(CODE_IN_TEXT)) {
		found.add(`HYPE-${match[1]}-${match[2]}`);
	}
	return [...found];
}
