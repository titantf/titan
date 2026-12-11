// Short share slugs: random, unguessable, URL safe. Uniform over the alphabet
// (bytes that would bias the modulo are drawn again).

import {
	SLUG_ALPHABET,
	SLUG_LENGTH,
} from "@hype/contracts/tf2-creations/common";

const UNBIASED_LIMIT =
	Math.floor(256 / SLUG_ALPHABET.length) * SLUG_ALPHABET.length;

export function newSlug(): string {
	let slug = "";
	while (slug.length < SLUG_LENGTH) {
		for (const byte of crypto.getRandomValues(new Uint8Array(SLUG_LENGTH))) {
			if (byte < UNBIASED_LIMIT && slug.length < SLUG_LENGTH) {
				slug += SLUG_ALPHABET[byte % SLUG_ALPHABET.length];
			}
		}
	}
	return slug;
}
