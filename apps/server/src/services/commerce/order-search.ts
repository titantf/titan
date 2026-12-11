// Search inside a player's exchange orders (Orders page). A row shows its
// type ("Withdraw Gems"), what was got and given ("Refined Metal", "gems"),
// its status ("Awaiting payment") and its number ("#1042"). Types and statuses
// are small fixed sets, so each word is matched against their text here and
// becomes an `$in` on the stored value; a word of digits also matches the
// order number. Every word has to match something on the row.
import type { ExchangeOrderStatus, ExchangeOrderType } from "@hype/db";

import { hasAllWords } from "../core/list-search";
import { numberHolds, numberWord } from "../core/list-search-number";

/** What an order row says about its type (type name + what moves). */
const TYPE_TEXT: Record<ExchangeOrderType, string> = {
	"Buy Credits": "Buy Credits",
	"Buy Gems": "Buy Gems Refined Metal",
	"Buy Keys": "Buy Keys",
	"Buy Refined": "Buy Refined Metal",
	"Sell Gems": "Sell Gems credits",
	"Withdraw Gems": "Withdraw Gems Refined Metal",
};

/** Status badge labels of the site (STATUS_LABEL in the web app). */
const STATUS_TEXT: Record<ExchangeOrderStatus, string> = {
	awaiting_payment: "Awaiting payment",
	awaiting_trade: "Waiting for staff",
	delivered: "Delivered",
	failed: "Failed",
	pending: "Pending",
	refunded: "Refunded",
};

const keysWhere = <K extends string>(
	texts: Record<K, string>,
	word: string
): K[] =>
	(Object.keys(texts) as K[]).filter((k) => hasAllWords(texts[k], [word]));

/** Mongo filter for the order rows holding every word ({} for no words). */
export function orderWordsFilter(
	words: readonly string[]
): Record<string, unknown> {
	if (words.length === 0) {
		return {};
	}
	return {
		$and: words.map((word) => {
			const types = keysWhere(TYPE_TEXT, word);
			const statuses = keysWhere(STATUS_TEXT, word);
			const digits = numberWord(word);
			const or = [
				...(types.length > 0 ? [{ type: { $in: types } }] : []),
				...(statuses.length > 0 ? [{ status: { $in: statuses } }] : []),
				...(digits ? [numberHolds("legacyId", digits)] : []),
			];
			// Mongo refuses an empty $or: a word nothing can hold matches no row.
			return or.length > 0 ? { $or: or } : { _id: { $exists: false } };
		}),
	};
}
