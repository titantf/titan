// What staff typed over the loaded stock (#4259). A field they did not touch is
// not in the draft: it shows the loaded value and is not sent.
import { parseCents, parseWhole } from "./staff-fields";

export interface StockDraft {
	price?: string;
	/** `from` is the quantity shown when the typing began. */
	qty?: { from: number; text: string };
}

interface LoadedStock {
	priceCents: number;
	quantity: number;
}

export interface StockPatch {
	priceCents?: number;
	quantity?: number;
	seenQuantity?: number;
}

/** What the two inputs show. */
export const stockFields = (
	draft: StockDraft,
	loaded: LoadedStock | undefined
) => ({
	price: draft.price ?? (loaded ? String(loaded.priceCents / 100) : ""),
	qty: draft.qty?.text ?? (loaded ? String(loaded.quantity) : ""),
});

/** The draft after a keystroke in one of the inputs. */
export const typeStock = (
	draft: StockDraft,
	field: "price" | "qty",
	text: string,
	loaded: LoadedStock
): StockDraft =>
	field === "price"
		? { ...draft, price: text }
		: { ...draft, qty: { from: draft.qty?.from ?? loaded.quantity, text } };

/**
 * The changed fields only. A new quantity goes with the one it was typed over,
 * so the server can refuse it when orders changed the stock since.
 */
export function stockPatch(
	draft: StockDraft,
	loaded: LoadedStock
): { patch: StockPatch } | { problem: string } {
	const typed = stockFields(draft, loaded);
	const priceCents = parseCents(typed.price);
	const quantity = parseWhole(typed.qty);
	if (priceCents === undefined || quantity === undefined) {
		return { problem: "Enter a valid price and a whole quantity" };
	}
	const patch: StockPatch = {};
	if (priceCents !== loaded.priceCents) {
		patch.priceCents = priceCents;
	}
	if (draft.qty && quantity !== loaded.quantity) {
		patch.quantity = quantity;
		patch.seenQuantity = draft.qty.from;
	}
	return Object.keys(patch).length > 0
		? { patch }
		: { problem: "Nothing changed" };
}
