// CSV of wallet history rows, built in the browser from the pages the history
// view fetched. No imports from client modules, so it is unit-tested with
// `bun test`.
import type { LedgerItem } from "@hype/contracts/ledger";
import { LEDGER_GROUP_LABELS } from "@hype/contracts/ledger";

/** Rows per file. More than this: narrow the dates and download again. */
export const CSV_MAX_ROWS = 5000;
/** Rows fetched per request while collecting (the API maximum). */
export const CSV_PAGE_SIZE = 100;

const HEADER = [
	"Date (UTC)",
	"Group",
	"Description",
	"Currency",
	"Amount",
	"Balance after",
	"Reason",
];

const NEEDS_QUOTES = /[",\r\n]/u;
/** A cell a spreadsheet would run as a formula. */
const FORMULA_START = /^[=+\-@\t\r]/u;

/**
 * One text cell: quoted when it holds a comma, quote or line break, and
 * defused when it starts like a formula (descriptions carry player and item
 * names, which players choose).
 */
export function csvText(value: string): string {
	const safe = FORMULA_START.test(value) ? `'${value}` : value;
	return NEEDS_QUOTES.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Credits are cents on the wire and dollars with two decimals in the file. */
export const csvAmount = (
	currency: LedgerItem["currency"],
	value: number
): string =>
	currency === "credits" ? (value / 100).toFixed(2) : String(value);

export function ledgerCsv(items: LedgerItem[]): string {
	const lines = items.map((item) =>
		[
			item.createdAt,
			csvText(LEDGER_GROUP_LABELS[item.group]),
			csvText(item.text),
			item.currency,
			csvAmount(item.currency, item.delta),
			csvAmount(item.currency, item.balanceAfter),
			csvText(item.reason),
		].join(",")
	);
	return `${[HEADER.join(","), ...lines].join("\r\n")}\r\n`;
}

/** "titan-wallet-history-2026-12-01.csv" */
export const csvFileName = (now: Date): string =>
	`titan-wallet-history-${now.toISOString().slice(0, 10)}.csv`;
