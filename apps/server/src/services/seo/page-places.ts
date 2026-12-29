// Where every page of a long list starts, for a list in `_id` order that is cut
// in pages of one size. Skipping to page 30 reads every row before it, each time
// (#4618). The last id of each full page is remembered, so a page starts right
// after the one before it. A page nobody read yet is found once by counting on
// from the nearest page that is known.

/** The id `skip` places after `after` (from the start without it), if there is one. */
export type FindId<Id> = (after: Id | null, skip: number) => Promise<Id | null>;

export function pagePlaces<Id>(size: number, findId: FindId<Id>) {
	/** Page number to the id of its last row; full pages only. */
	const lastIds = new Map<number, Id>();

	/** The id page `page` (from 1) starts after; null: at the first row. */
	async function startAfter(
		page: number
	): Promise<{ after: Id | null } | "past the end"> {
		if (page <= 1) {
			return { after: null };
		}
		let known = page - 1;
		while (known > 0 && !lastIds.has(known)) {
			known -= 1;
		}
		const from = lastIds.get(known) ?? null;
		if (known === page - 1) {
			return { after: from };
		}
		const last = await findId(from, (page - 1 - known) * size - 1);
		if (last === null) {
			return "past the end";
		}
		lastIds.set(page - 1, last);
		return { after: last };
	}

	/** Tells where page `page` ended, once its rows are read. */
	function ended(page: number, ids: readonly Id[]) {
		const last = ids[size - 1];
		if (last !== undefined) {
			lastIds.set(page, last);
		}
	}

	return { ended, startAfter };
}
