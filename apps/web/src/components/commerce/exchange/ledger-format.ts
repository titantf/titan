// How wallet amounts are written on the exchange pages. Credits are integer
// cents ("$12.34"); gems, lucky coins and tokens are whole numbers.
import type { LedgerGroup, WalletCurrency } from "@hype/contracts/ledger";
import { LEDGER_GROUPS, WALLET_CURRENCIES } from "@hype/contracts/ledger";

import { formatCredits, formatNumber } from "@/lib/format";

export {
	LEDGER_GROUP_LABELS,
	LEDGER_GROUPS,
	WALLET_CURRENCIES,
} from "@hype/contracts/ledger";

export const CURRENCY_LABELS: Record<WalletCurrency, string> = {
	credits: "Credits",
	gems: "Gems",
	luckycoins: "Lucky coins",
	tokens: "Daily tokens",
};

/** "$12.34" for credits, "1,200" for the others. */
export const formatAmount = (
	currency: WalletCurrency,
	value: number
): string =>
	currency === "credits" ? formatCredits(value) : formatNumber(value);

/** "+$12.34", "−1,200" or the plain zero: the sign is always written out. */
export function formatSigned(currency: WalletCurrency, delta: number): string {
	if (delta === 0) {
		return formatAmount(currency, 0);
	}
	return `${delta > 0 ? "+" : "−"}${formatAmount(currency, Math.abs(delta))}`;
}

/** Text colour class for a signed amount (the sign itself carries the meaning). */
export const signTone = (delta: number): string => {
	if (delta > 0) {
		return "text-success";
	}
	return delta < 0 ? "text-destructive" : "text-muted-foreground";
};

export const isWalletCurrency = (value: unknown): value is WalletCurrency =>
	typeof value === "string" &&
	(WALLET_CURRENCIES as readonly string[]).includes(value);

export const isLedgerGroup = (value: unknown): value is LedgerGroup =>
	typeof value === "string" &&
	(LEDGER_GROUPS as readonly string[]).includes(value);

/** "1 h 10 min", "45 min", "2 h". */
export function formatPlayTime(seconds: number): string {
	const minutes = Math.floor(Math.max(0, seconds) / 60);
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	if (hours === 0) {
		return `${rest} min`;
	}
	return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
