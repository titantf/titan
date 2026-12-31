// The changes an admin has made to a weapon list and not saved yet (#1706).
// They stay in this browser, so a closed tab loses nothing. Pure.
import { attributesOf, sameAttributes } from "@hype/contracts/balance/changes";
import type {
	BalanceAttribute,
	BalanceChange,
	BalanceListId,
} from "@hype/contracts/balance/lists";

export interface BalanceDraft {
	/** The version that was live when the first change was made. */
	base: number;
	edits: BalanceChange[];
}

export const NO_DRAFT: BalanceDraft = { base: 0, edits: [] };

/** What the browser keeps a draft under, with whose it is after it. */
export const draftName = (list: BalanceListId) => `titan:balance-draft:${list}`;

const isAttribute = (value: unknown): value is BalanceAttribute => {
	const row = value as BalanceAttribute | null;
	return typeof row?.name === "string" && typeof row.value === "string";
};

const isEdit = (value: unknown): value is BalanceChange => {
	const edit = value as BalanceChange | null;
	return (
		typeof edit?.id === "string" &&
		Array.isArray(edit.attributes) &&
		edit.attributes.every(isAttribute)
	);
};

/** What the browser kept; anything it cannot read is no draft. */
export function readDraft(text: string | null): BalanceDraft {
	try {
		const kept = JSON.parse(text ?? "null") as BalanceDraft | null;
		return typeof kept?.base === "number" &&
			Array.isArray(kept.edits) &&
			kept.edits.every(isEdit)
			? { base: kept.base, edits: kept.edits }
			: NO_DRAFT;
	} catch {
		return NO_DRAFT;
	}
}

/** The edits that still change something on what is live now. */
export const openEdits = (
	list: BalanceListId,
	live: readonly BalanceChange[],
	{ edits }: BalanceDraft
): BalanceChange[] =>
	edits.filter(({ attributes, id }) => {
		const now = attributesOf(list, live, id);
		return now !== null && !sameAttributes(now, attributes);
	});

/** The draft with one weapon set; back to what is live takes it out. */
export function withEdit(
	list: BalanceListId,
	live: { changes: readonly BalanceChange[]; version: number },
	draft: BalanceDraft,
	edit: BalanceChange
): BalanceDraft {
	const edits = openEdits(list, live.changes, {
		...draft,
		edits: [...draft.edits.filter(({ id }) => id !== edit.id), edit],
	});
	return {
		base: draft.edits.length === 0 ? live.version : draft.base,
		edits,
	};
}
