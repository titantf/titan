// CSV of ledger rows (XP and wallets), built in the browser from the pages the
// history view fetched. No imports from client modules, so it is unit-tested with
// `bun test`.
import { LEDGER_GROUP_LABELS, type LedgerItem } from "@hype/contracts/ledger";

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
	"Link",
];

const NEEDS_QUOTES = /[",\r\n]/;
/** A cell a spreadsheet would run as a formula. */
const FORMULA_START = /^[=+\-@\t\r]/;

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

/** Columns added when the rows name their player (the whole economy). */
const PLAYER_HEADER = ["Player", "Player ID", "Country"];

/** `origin` makes the links whole addresses ("https://titan.tf"). */
export function ledgerCsv(items: LedgerItem[], origin = ""): string {
	const players = items.some((item) => item.player);
	const lines = items.map((item) =>
		[
			item.createdAt,
			...(players
				? [
						csvText(item.player?.name ?? ""),
						item.player?.id ?? "",
						csvText(item.player?.country ?? ""),
					]
				: []),
			csvText(LEDGER_GROUP_LABELS[item.group]),
			csvText(item.text),
			item.currency,
			csvAmount(item.currency, item.delta),
			csvAmount(item.currency, item.balanceAfter),
			csvText(item.reason),
			item.href ? csvText(`${origin}${item.href}`) : "",
		].join(",")
	);
	const header = players
		? [...HEADER.slice(0, 1), ...PLAYER_HEADER, ...HEADER.slice(1)]
		: HEADER;
	return `${[header.join(","), ...lines].join("\r\n")}\r\n`;
}

/** "titan-ledger-2026-12-01.csv", or with a name: "titan-ledger-hal-2026-12-01.csv". */
export function csvFileName(now: Date, name = ""): string {
	const slug = name
		.toLowerCase()
		.replaceAll(/[^a-z0-9]+/g, "-")
		.replaceAll(/^-+|-+$/g, "")
		.slice(0, 40);
	return `titan-ledger-${slug ? `${slug}-` : ""}${now.toISOString().slice(0, 10)}.csv`;
}
