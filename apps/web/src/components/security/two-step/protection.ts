// Which actions ask for a code. The server decides with the same rules (the
// browser only uses them to open the prompt before it sends the request, the
// server refuses a protected request that carries no fresh code).

/** Actions the player may switch on or off. */
export type OptionalCheck =
	| "withdrawal"
	| "trade-link"
	| "trade"
	| "market-sale";

/** Checks nobody can switch off while two-step verification is on. */
export type FixedCheck =
	| "sign-in"
	| "turn-off"
	| "new-backup-codes"
	| "lower-protection";

export type CodeCheck = OptionalCheck | FixedCheck;

/** The player's choices, saved with the account. Money is in cents. */
export interface ProtectionChoices {
	/** Ask for sales worth this much or more. 0 asks for every sale. */
	marketSaleFromCents: number;
	marketSales: boolean;
	tradeLink: boolean;
	trades: boolean;
	withdrawals: boolean;
}

export type ProtectionToggle = Exclude<
	keyof ProtectionChoices,
	"marketSaleFromCents"
>;

/**
 * Defaults for a player who just turned it on: everything that moves items
 * or credits away for good is protected. Small market sales are left alone
 * so selling a duplicate stays one click.
 */
export const DEFAULT_PROTECTION: ProtectionChoices = {
	marketSaleFromCents: 2000,
	marketSales: true,
	tradeLink: true,
	trades: true,
	withdrawals: true,
};

/** The amounts the player can pick from (cents). 0 is "every sale". */
export const SALE_AMOUNTS = [0, 500, 2000, 5000, 10_000] as const;

/**
 * After a code is accepted, the optional checks are quiet for this long on
 * the same session, so a trading session asks once and not for every offer.
 * Sign-in and the security changes never use it.
 */
export const FRESH_FOR_MS = 10 * 60_000;

/** One row of "What asks for a code", in the order shown. */
export const PROTECTION_ROWS: readonly {
	check: OptionalCheck;
	key: ProtectionToggle;
	label: string;
	why: string;
}[] = [
	{
		check: "withdrawal",
		key: "withdrawals",
		label: "Withdrawals",
		why: "What you withdraw leaves the site through the trade bot and cannot be brought back.",
	},
	{
		check: "trade-link",
		key: "tradeLink",
		label: "Changing your Steam trade URL",
		why: "A changed URL sends your next withdrawal to someone else's Steam account.",
	},
	{
		check: "trade",
		key: "trades",
		label: "Trades",
		why: "Asked when you send or accept an offer. A finished trade cannot be undone.",
	},
	{
		check: "market-sale",
		key: "marketSales",
		label: "Market sales",
		why: "Selling a good item for almost nothing is how a thief hands it to a second account. Counted by what the item is worth, not by the price typed in.",
	},
];

const TOGGLE_OF: Record<OptionalCheck, ProtectionToggle> = {
	"market-sale": "marketSales",
	trade: "trades",
	"trade-link": "tradeLink",
	withdrawal: "withdrawals",
};

const FIXED: readonly CodeCheck[] = [
	"sign-in",
	"turn-off",
	"new-backup-codes",
	"lower-protection",
];

export type CodeReason =
	/** Two-step verification is off: nothing asks. */
	| "off"
	/** A check nobody can switch off. */
	| "always"
	/** Sign-in on a device remembered for 30 days. */
	| "remembered-device"
	/** The player switched this check off. */
	| "choice-off"
	/** The player switched this check on. */
	| "choice-on"
	/** A market sale worth less than the player's amount. */
	| "under-amount"
	/** A code was accepted on this session a few minutes ago. */
	| "just-verified";

export interface CodeAnswer {
	reason: CodeReason;
	required: boolean;
}

/**
 * Does this action ask for a code now? `amountCents` is what a market sale is
 * worth: the higher of the listing price and the item's usual price (so a
 * $40 item listed for $0.01 still asks). An unknown worth asks.
 */
export function needsCode({
	amountCents,
	check,
	choices,
	deviceRemembered = false,
	enabled,
	lastVerifiedAt = null,
	now,
}: {
	amountCents?: number | null;
	check: CodeCheck;
	choices: ProtectionChoices;
	deviceRemembered?: boolean;
	enabled: boolean;
	/** When this session last had a code accepted (ms), if ever. */
	lastVerifiedAt?: number | null;
	now: number;
}): CodeAnswer {
	if (!enabled) {
		return { reason: "off", required: false };
	}
	if (check === "sign-in") {
		return deviceRemembered
			? { reason: "remembered-device", required: false }
			: { reason: "always", required: true };
	}
	if (FIXED.includes(check)) {
		return { reason: "always", required: true };
	}
	const optional = check as OptionalCheck;
	if (!choices[TOGGLE_OF[optional]]) {
		return { reason: "choice-off", required: false };
	}
	if (
		optional === "market-sale" &&
		typeof amountCents === "number" &&
		amountCents < choices.marketSaleFromCents
	) {
		return { reason: "under-amount", required: false };
	}
	if (
		lastVerifiedAt !== null &&
		now >= lastVerifiedAt &&
		now - lastVerifiedAt < FRESH_FOR_MS
	) {
		return { reason: "just-verified", required: false };
	}
	return { reason: "choice-on", required: true };
}

/**
 * Does saving `next` over `prev` protect less? Lowering asks for a code
 * (check "lower-protection"), raising does not: a thief on a stolen session
 * must not be able to switch the checks off first.
 */
export function lowersProtection(
	prev: ProtectionChoices,
	next: ProtectionChoices
): boolean {
	for (const row of PROTECTION_ROWS) {
		if (prev[row.key] && !next[row.key]) {
			return true;
		}
	}
	return (
		prev.marketSales &&
		next.marketSales &&
		next.marketSaleFromCents > prev.marketSaleFromCents
	);
}

/** How many of the optional checks are on, for the status line. */
export const protectedCount = (choices: ProtectionChoices): number =>
	PROTECTION_ROWS.filter((row) => choices[row.key]).length;
