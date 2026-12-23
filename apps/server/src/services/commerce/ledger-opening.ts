// "Before history started": one row per currency for what a player held
// before the ledger's first row of it. Its amount is the balance just before
// that first row (balanceAfter minus delta); with no row at all it is the
// whole balance on the profile (XP: the score). It names no source and links
// nowhere: nothing about those older changes is known, so nothing is guessed.
// The row sits 1 ms before the first row it opens. With no row of its own it
// sits 1 ms before the first row anyone has in that ledger (the wallet, or
// XP): every change since then writes a row, so the balance was already held
// when history started. Only an empty ledger puts it at the read time.
// It is merged into the pages by that time.
import {
	LEDGER_CURRENCIES,
	LEDGER_OPENING_REASON,
	type LedgerCurrency,
	type LedgerGroup,
	type LedgerItem,
	ledgerSentence,
} from "@hype/contracts/ledger";
import {
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	XpEntryModel,
} from "@hype/db";
import { dateOrNull } from "@hype/db/lib/created-at";

export interface LedgerOpening {
	amount: number;
	/** 1 ms before the player's first row, else before the ledger's first row. */
	at: Date;
	currency: LedgerCurrency;
	/** Whether the currency has any ledger row. */
	hasRows: boolean;
}

interface FirstRow {
	balanceAfter: number;
	/** Absent or the epoch on an imported row (`dateOrNull` gives null). */
	createdAt?: Date | null;
	delta: number;
}

const FIRST_ROW = { balanceAfter: 1, createdAt: 1, delta: 1 } as const;

/** The profile field that holds each currency's balance. */
export const BALANCE_FIELD: Record<LedgerCurrency, string> = {
	credits: "credits",
	gems: "gems",
	luckycoins: "luckycoins",
	xp: "score",
};

function firstRow(
	userId: mongoose.Types.ObjectId,
	currency: LedgerCurrency
): Promise<FirstRow | null> {
	if (currency === "xp") {
		return XpEntryModel.findOne({ userId }, FIRST_ROW)
			.sort({ createdAt: 1, _id: 1 })
			.lean<FirstRow>()
			.exec();
	}
	return LedgerEntryModel.findOne({ currency, userId }, FIRST_ROW)
		.sort({ createdAt: 1, _id: 1 })
		.lean<FirstRow>()
		.exec();
}

/** How long "no row yet" is kept; a found start is kept for good. */
const NO_START_TTL_MS = 10 * 60 * 1000;
type Book = "wallet" | "xp";
const starts = new Map<Book, { at: Date | null; until: number }>();

/**
 * When the ledger that holds `currency` began: the time of its first row for
 * anyone, or null before there is one. Every wallet currency is written by
 * the same code, so they share one start; XP has its own. The `_id` index
 * finds it. A found start is kept (the first row stays the first); "none
 * yet" for 10 minutes.
 */
async function historyStart(
	currency: LedgerCurrency,
	now: Date
): Promise<Date | null> {
	const book: Book = currency === "xp" ? "xp" : "wallet";
	const kept = starts.get(book);
	if (kept && kept.until > now.getTime()) {
		return kept.at;
	}
	const row =
		book === "xp"
			? await XpEntryModel.findOne({}, { createdAt: 1 })
					.sort({ _id: 1 })
					.lean<{ createdAt: Date }>()
					.exec()
			: await LedgerEntryModel.findOne({}, { createdAt: 1 })
					.sort({ _id: 1 })
					.lean<{ createdAt: Date }>()
					.exec();
	const at = dateOrNull(row?.createdAt);
	starts.set(book, {
		at,
		until: at ? Number.POSITIVE_INFINITY : now.getTime() + NO_START_TTL_MS,
	});
	return at;
}

/**
 * The balance in a profile field as it is stored (missing or bad: 0). A score
 * from the old site can hold a fraction of an XP: round it to show it.
 */
export const balanceOf = (
	profile: Record<string, unknown> | null | undefined,
	currency: LedgerCurrency
): number => {
	const value = Number(profile?.[BALANCE_FIELD[currency]] ?? 0);
	return Number.isFinite(value) ? value : 0;
};

/**
 * The opening of each of `currencies` for one player. A currency whose
 * opening is 0 is left out: the player started it with the ledger.
 */
export async function ledgerOpenings(
	userId: string,
	currencies: readonly LedgerCurrency[] = LEDGER_CURRENCIES,
	now: Date = new Date()
): Promise<LedgerOpening[]> {
	const id = new mongoose.Types.ObjectId(userId);
	const [profile, firsts] = await Promise.all([
		ProfileModel.findOne(
			{ userId: id },
			Object.fromEntries(currencies.map((c) => [BALANCE_FIELD[c], 1]))
		)
			.lean<Record<string, unknown>>()
			.exec(),
		Promise.all(currencies.map((currency) => firstRow(id, currency))),
	]);
	const openings = await Promise.all(
		currencies.map(async (currency, index): Promise<LedgerOpening | null> => {
			const first = firsts[index];
			const amount = Math.round(
				first ? first.balanceAfter - first.delta : balanceOf(profile, currency)
			);
			if (!amount) {
				return null;
			}
			const start = first
				? dateOrNull(first.createdAt)
				: await historyStart(currency, now);
			return {
				amount,
				at: start ? new Date(Math.min(start.getTime() - 1, +now)) : now,
				currency,
				hasRows: Boolean(first),
			};
		})
	);
	return openings.filter((o): o is LedgerOpening => o !== null);
}

/** The wire row of an opening. */
export const openingItem = (opening: LedgerOpening): LedgerItem => ({
	balanceAfter: opening.amount,
	createdAt: opening.at.toISOString(),
	currency: opening.currency,
	delta: opening.amount,
	group: "other" satisfies LedgerGroup,
	href: null,
	id: `opening-${opening.currency}`,
	reason: LEDGER_OPENING_REASON,
	text: ledgerSentence(LEDGER_OPENING_REASON, opening.amount),
});

export interface OpeningWindow {
	/** The page's cursor position: openings at or after it were on an earlier page. */
	before?: Date;
	/** The oldest row on this page; none when this is the last page. */
	oldestOnPage?: Date;
}

/**
 * The openings that belong on one page, newest first: older than the
 * cursor, and not older than the page's oldest row unless it is the last
 * page. Each opening lands on exactly one page.
 */
export const openingsForPage = (
	openings: LedgerOpening[],
	window: OpeningWindow
): LedgerOpening[] =>
	openings
		.filter(
			(o) =>
				(!window.before || o.at < window.before) &&
				(!window.oldestOnPage || o.at >= window.oldestOnPage)
		)
		.sort((a, b) => b.at.getTime() - a.at.getTime());
