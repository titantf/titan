// What a trade note, a wanted-offers text or a trade comment may not offer.
// The board is for TF2 items, keys and metal between players. Valve's rules
// and titan.tf's own forbid trading TF2 items for real money, gift cards or
// crypto, and titan.tf credits, gems and site items never leave the site, so
// text offering any of these is refused when it is written (not hidden
// later). The rule is plain code with no imports: the contract schemas refine
// with it and the server services assert it, so both apply the same rule.

/** What a refused text offers. */
export const FORBIDDEN_OFFER_KINDS = [
	"real-money",
	"gift-card",
	"crypto",
	"site-currency",
] as const;
export type ForbiddenOfferKind = (typeof FORBIDDEN_OFFER_KINDS)[number];

export interface ForbiddenOffer {
	kind: ForbiddenOfferKind;
	/** The words in the text that broke the rule, as written. */
	match: string;
}

/** Each kind's patterns, checked on lower-case text. Order is report order. */
const PATTERNS: readonly [ForbiddenOfferKind, RegExp][] = [
	// Gift cards and wallet codes first: "steam wallet code" is a gift card,
	// not the word "wallet" on its own.
	[
		"gift-card",
		/\bgift\s*-?\s*(?:cards?|codes?)\b|\b(?:steam|amazon|itunes|apple|google\s*play|psn|playstation|xbox|nintendo|visa|g2a)\s*(?:gift\s*)?(?:cards?|codes?|credit)\b|\bsteam\s*wallet\b|\bwallet\s*(?:codes?|funds?|cards?|balance)\b/u,
	],
	[
		"crypto",
		/\b(?:crypto(?:currenc(?:y|ies))?|bitcoins?|btc|eth|ethereum|ether|usdt|usdc|tether|litecoin|ltc|doge(?:coin)?|monero|xmr|bnb|solana|xrp|ripple|nfts?)\b/u,
	],
	[
		"real-money",
		/[$€£¥₽₹₩]\s*\d|\d\s*(?:[$€£¥₽₹₩]|usd|eur|gbp|cad|aud|rub|dollars?|euros?|bucks|quid)\b|\b(?:usd|eur|gbp|dollars?|euros?|bucks|quid|cash|money|pay\s*-?\s*pal|venmo|cash\s*-?\s*app|zelle|revolut|skrill|payoneer|western\s*union|wise\s*transfer|bank\s*transfer|wire\s*transfer|rmt|(?:credit|debit)\s*cards?)\b/u,
	],
	[
		"site-currency",
		/\btitan\s*(?:\.\s*tf)?\s*(?:credits?|gems?|items?|plus|\+|coins?|tokens?|inventory|market)|\b(?:site|store|black\s*market)\s*(?:credits?|gems?|items?)\b|\bcredits?\b|\bgems?\b|\blucky\s*coins?\b/u,
	],
];

/**
 * Characters a writer can swap in for letters to slip past the patterns. A
 * "1" stands for an i or an l, so both readings are checked.
 */
const LOOKALIKE_READINGS: readonly Readonly<Record<string, string>>[] = [
	{ "@": "a", "0": "o", "1": "i", "3": "e", "5": "s" },
	{ "@": "a", "0": "o", "1": "l", "3": "e", "5": "s" },
];
/** Look-alikes only stand for letters next to letters ("p@ypal", "b1tcoin"). */
const LOOKALIKE_IN_WORD = /(?<=[a-z])[@0135]|[@0135](?=[a-z])/gu;
const INVISIBLE = /[­​-‏⁠﻿]/gu;

/** Lower case, compatibility forms folded, invisible characters dropped. */
function folded(text: string): string {
	return text.normalize("NFKC").toLowerCase().replace(INVISIBLE, "");
}

/** The text as written, then with each reading of its look-alikes. */
function readings(text: string): string[] {
	const plain = folded(text);
	return [
		plain,
		...LOOKALIKE_READINGS.map((letters) =>
			plain.replace(LOOKALIKE_IN_WORD, (character) => letters[character] ?? "")
		),
	];
}

/**
 * The first thing `text` offers that the board does not allow, or null when
 * the text keeps to keys, metal and items.
 */
export function findForbiddenOffer(text: string): ForbiddenOffer | null {
	const variants = readings(text);
	for (const [kind, pattern] of PATTERNS) {
		for (const variant of variants) {
			const found = pattern.exec(variant);
			if (found) {
				return { kind, match: found[0].trim() };
			}
		}
	}
	return null;
}

const KIND_WORDS: Readonly<Record<ForbiddenOfferKind, string>> = {
	crypto: "crypto",
	"gift-card": "gift cards or wallet codes",
	"real-money": "real money",
	"site-currency": "titan.tf credits, gems or site items",
};

/** The message a refused text gets, naming what it offered. */
export function forbiddenOfferMessage(offer: ForbiddenOffer): string {
	return `Trades here are for TF2 items, keys and metal only; offers of ${KIND_WORDS[offer.kind]} are not allowed ("${offer.match}")`;
}
