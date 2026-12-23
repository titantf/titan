// Where a dragged row of the Customise list (place-list.tsx) can land, kept
// apart from React so it can be tested. Every landing spot is a line under
// some row: "behind that row", or "first in the list that starts there".

/** One row of the list, top to bottom. */
export interface PlaceRow {
	/** The submenu this row stands for: it has pages of its own. */
	group?: string;
	/** The item's id; a heading's is the place it names. */
	id: string;
	kind: "heading" | "item";
	/** 1 for a page inside an open submenu. */
	level: 0 | 1;
	open?: boolean;
	/** A submenu's pages, in order, also while it is shut. */
	pages?: readonly string[];
	/** The place the row is in; a heading's is the place it names. */
	place: string;
}

export interface PlaceSlot {
	/** The item it lands behind; null for the first spot of the place. */
	after: string | null;
	/** Lands in this shut submenu, at its end. */
	into?: string;
	level: 0 | 1;
	place: string;
	/** The row (rowKey) whose bottom edge the landing line sits on. */
	under: string;
}

/** Top and bottom of a row, in px from the top of the list. */
export interface RowBox {
	bottom: number;
	top: number;
}

export type Fits = (id: string, place: string) => boolean;

/** The middle part of a shut submenu's row that takes a page in. */
const INTO_FROM = 0.3;
const INTO_TO = 0.7;

export const rowKey = (row: Pick<PlaceRow, "id" | "kind">) =>
	row.kind === "heading" ? `#${row.id}` : row.id;

/** A dragged submenu takes its open pages along. */
const others = (rows: readonly PlaceRow[], id: string) => {
	const own = rows.find((row) => row.kind === "item" && row.id === id);
	return rows.filter(
		(row) =>
			row.kind === "heading" ||
			(row.id !== id && (!own?.group || row.place !== own.group))
	);
};

/** Every spot `id` can land on, top to bottom, the one it is on included. */
export function slotsFor(
	rows: readonly PlaceRow[],
	id: string,
	fits: Fits
): PlaceSlot[] {
	const list = others(rows, id);
	const out: PlaceSlot[] = [];
	list.forEach((row, index) => {
		const under = rowKey(row);
		if (row.kind === "heading") {
			if (fits(id, row.id)) {
				out.push({ after: null, level: 0, place: row.id, under });
			}
			return;
		}
		if (row.group && row.open && fits(id, row.group)) {
			out.push({ after: null, level: 1, place: row.group, under });
		}
		if (!(row.group && row.open) && fits(id, row.place)) {
			out.push({ after: row.id, level: row.level, place: row.place, under });
		}
		// An open submenu ends here: behind it, back on the first level.
		const next = list[index + 1];
		const parent = list.findLast(
			(other, at) => at <= index && other.kind === "item" && other.level === 0
		);
		const ends = parent?.group && parent.open && next?.level !== 1;
		if (ends && fits(id, parent.place)) {
			out.push({ after: parent.id, level: 0, place: parent.place, under });
		}
	});
	return out;
}

/** The spot `id` is on now. */
export function slotNow(
	rows: readonly PlaceRow[],
	id: string,
	slots: readonly PlaceSlot[]
): number {
	const own = rows.find((row) => row.kind === "item" && row.id === id);
	const before = rows
		.slice(0, own ? rows.indexOf(own) : 0)
		.findLast((row) => row.kind === "item" && row.place === own?.place);
	return slots.findIndex(
		(slot) => slot.place === own?.place && slot.after === (before?.id ?? null)
	);
}

/** A spot and the height of its landing line; none for a shut submenu. */
export interface Landing {
	line: number | null;
	slot: PlaceSlot;
}

/**
 * The spot under the pointer at height `y`: the nearest line, or inside a shut
 * submenu while the pointer is on the middle of its row. Null leaves the row
 * where it is. The dragged row's box holds its open pages too.
 */
export function slotAt(
	rows: readonly PlaceRow[],
	boxes: ReadonlyMap<string, RowBox>,
	id: string,
	y: number,
	fits: Fits
): Landing | null {
	const own = boxes.get(id);
	const folder = others(rows, id).find((row) => {
		const box = boxes.get(rowKey(row));
		if (!(row.group && !row.open && box && fits(id, row.group))) {
			return false;
		}
		const at = (y - box.top) / (box.bottom - box.top);
		return at >= INTO_FROM && at <= INTO_TO;
	});
	if (folder?.group) {
		const slot: PlaceSlot = {
			after: folder.pages?.at(-1) ?? null,
			into: folder.id,
			level: 1,
			place: folder.group,
			under: rowKey(folder),
		};
		return { line: null, slot };
	}
	const slots = slotsFor(rows, id, fits);
	const now = slotNow(rows, id, slots);
	let best: Landing | null = null;
	let least = Number.POSITIVE_INFINITY;
	slots.forEach((slot, index) => {
		// The spot behind the submenu that this row ends sits below the row.
		const below = index > now && slot.under === slots[now]?.under && own;
		const line = (below || boxes.get(slot.under))?.bottom;
		if (line === undefined) {
			return;
		}
		// Its own box is all "stay here".
		const away =
			index === now && own
				? Math.max(own.top - y, y - own.bottom, 0)
				: Math.abs(line - y);
		// Two spots on one line: above it the inner one, below it the outer one.
		if (away < least || (away === least && y > line)) {
			least = away;
			best = index === now ? null : { line, slot };
		}
	});
	return best;
}

/** A place of the list with its heading. */
export interface PlaceHeading {
	id: string;
	title: string;
}

/** The list top to bottom: each heading, its items, and open submenus' pages. */
export function placeRows(
	headings: readonly PlaceHeading[],
	itemsOf: (place: string) => readonly string[],
	groupOf: (id: string) => string | undefined,
	open: ReadonlySet<string>
): PlaceRow[] {
	return headings.flatMap(({ id: place }) => [
		{ id: place, kind: "heading" as const, level: 0 as const, place },
		...itemsOf(place).flatMap((id): PlaceRow[] => {
			const group = groupOf(id);
			if (!group) {
				return [{ id, kind: "item", level: 0, place }];
			}
			const pages = itemsOf(group);
			const isOpen = open.has(id);
			return [
				{ group, id, kind: "item", level: 0, open: isOpen, pages, place },
				...(isOpen ? pages : []).map(
					(page): PlaceRow => ({
						id: page,
						kind: "item",
						level: 1,
						place: group,
					})
				),
			];
		}),
	]);
}
