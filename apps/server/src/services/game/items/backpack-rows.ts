// The rows of the grouped backpack in game (./reads.ts `inventoryPage`). A big
// backpack is counted from an index and only its few marked copies are read:
// all 14,000 documents of one player for every page took 230 ms and up to 1.7 s
// (#4615). Always as it is now: nothing here is remembered but the catalog.
import { InventoryItemModel } from "@hype/db";

import { storeCatalog } from "../../inventory/catalog-cache";
import { type Mark, markedCopies } from "../../inventory/marked-copies";
import { isOwnRow } from "../../inventory/own-rows";
import { stackKey } from "../../inventory/unusual-stacks";
import type { ObjectId } from "../core/types";

/** What a backpack row stands for, in the order of the list. */
export const KIND = { received: 0, wrapped: 1, plain: 2 } as const;

export interface BackpackRow {
	count: number;
	favourite: boolean;
	/** The oldest copy. */
	firstId: ObjectId;
	/** Null for the presents of others: what is inside stays a surprise. */
	item: ObjectId | null;
	kind: number;
	/** The copy, when it has a row of its own (../../inventory/own-rows.ts). */
	own: ObjectId | null;
	shiny: boolean;
	unusual: number | null;
}

export interface BackpackAsk {
	/** Only copies of these items, and no presents: a filter would tell. */
	items: ObjectId[] | undefined;
	/** Only Unusual copies, and no presents. */
	unusualOnly: boolean;
	userId: ObjectId;
}

/** The marks of the copies that are not plain ones. */
const MARKS: readonly Mark[] = [
	"present",
	"unusual",
	"shiny",
	"strange",
	"name",
	"text",
];

interface MarkedCopy {
	_id: ObjectId;
	customName?: unknown;
	customText?: unknown;
	favourite?: boolean | null;
	itemId: ObjectId;
	shiny?: boolean | null;
	strange?: unknown;
	unusual?: number | null;
	wrap?: { by?: unknown } | null;
}

const copiesWith = (match: Record<string, unknown>, marks: readonly Mark[]) =>
	markedCopies<MarkedCopy>(match, marks, {
		"customName.at": 1,
		"customText.at": 1,
		favourite: 1,
		itemId: 1,
		shiny: 1,
		"strange.at": 1,
		unusual: 1,
		"wrap.by": 1,
	});

/** The row a marked copy is in, as if it were alone there. */
function rowOf(copy: MarkedCopy, userId: ObjectId): BackpackRow {
	const by = copy.wrap?.by;
	const row = {
		count: 1,
		favourite: Boolean(copy.favourite),
		firstId: copy._id,
		own: null,
	};
	if (by && String(by) !== String(userId)) {
		return {
			...row,
			item: null,
			kind: KIND.received,
			shiny: false,
			unusual: null,
		};
	}
	return {
		...row,
		item: copy.itemId,
		kind: by ? KIND.wrapped : KIND.plain,
		own: !by && isOwnRow(copy) ? copy._id : null,
		shiny: copy.shiny === true,
		unusual: copy.unusual && copy.unusual > 0 ? copy.unusual : null,
	};
}

/** One row for the copies that are alike; the oldest copy comes first. */
function grouped(copies: readonly BackpackRow[]): BackpackRow[] {
	const rows = new Map<string, BackpackRow>();
	for (const copy of copies) {
		const stack = stackKey(copy.item, copy.unusual, copy.shiny);
		const key = `${copy.kind}:${stack}:${copy.own ?? ""}`;
		const row = rows.get(key);
		if (row) {
			row.count += 1;
			row.favourite ||= copy.favourite;
		} else {
			rows.set(key, { ...copy });
		}
	}
	return [...rows.values()];
}

/** Holds all that `countedCopies` asks for (@hype/db models/items.ts). */
const COUNT_INDEX = {
	userId: 1,
	favourite: 1,
	itemId: 1,
	_id: -1,
	paidPrice: 1,
	noResale: 1,
	quantity: 1,
} as const;

/**
 * Copies per item, answered from COUNT_INDEX without reading a document:
 * `match` and the group name no other field. The index is named because
 * MongoDB picks the one by item for a few items, and then reads every copy.
 */
const countedCopies = async (
	match: Record<string, unknown>
): Promise<BackpackRow[]> => {
	const items = await InventoryItemModel.aggregate<{
		_id: ObjectId | null;
		count: number;
		favourite: boolean | null;
		firstId: ObjectId;
	}>([
		{ $match: match },
		{
			$group: {
				_id: "$itemId",
				count: { $sum: 1 },
				favourite: { $max: "$favourite" },
				firstId: { $min: "$_id" },
			},
		},
	]).hint(COUNT_INDEX);
	return items.map(({ _id, count, favourite, firstId }) => ({
		count,
		favourite: Boolean(favourite),
		firstId,
		item: _id,
		kind: KIND.plain,
		own: null,
		shiny: false,
		unusual: null,
	}));
};

/** `all` without the marked copies: only their items are counted again. */
async function plainRows(
	userId: ObjectId,
	all: BackpackRow[],
	marked: readonly MarkedCopy[]
): Promise<BackpackRow[]> {
	if (marked.length === 0) {
		return all;
	}
	const again = new Map(
		marked.map(({ itemId }) => [String(itemId), itemId] as const)
	);
	const counted = await countedCopies({
		_id: { $nin: marked.map((copy) => copy._id) },
		itemId: { $in: [...again.values()] },
		userId,
	});
	return [...all.filter((row) => !again.has(String(row.item))), ...counted];
}

/** Every row of the backpack that is asked for, in no order. */
async function allRows({
	items,
	unusualOnly,
	userId,
}: BackpackAsk): Promise<BackpackRow[]> {
	const match = { userId, ...(items ? { itemId: { $in: items } } : {}) };
	if (unusualOnly) {
		const copies = await copiesWith({ ...match, "wrap.by": null }, ["unusual"]);
		return grouped(copies.map((copy) => rowOf(copy, userId)));
	}
	const [all, marked] = await Promise.all([
		countedCopies(match),
		copiesWith(match, MARKS),
	]);
	const rows = grouped(marked.map((copy) => rowOf(copy, userId)));
	return [
		...(items ? rows.filter((row) => row.kind === KIND.plain) : rows),
		...(await plainRows(userId, all, marked)),
	];
}

type SortKey = readonly (number | string)[];

function byKey(a: SortKey, b: SortKey): number {
	for (const [n, mine] of a.entries()) {
		const other = b[n] ?? "";
		if (mine !== other) {
			return mine < other ? -1 : 1;
		}
	}
	return 0;
}

/**
 * The rows by kind, type and name; those of an item together, the plain one
 * first. `unusualFirst`: the Unusual rows before all others. An item that is
 * gone from the catalog has no row.
 */
export async function backpackRows(
	ask: BackpackAsk,
	unusualFirst: boolean
): Promise<BackpackRow[]> {
	const rows = await allRows(ask);
	const catalog = await storeCatalog(
		rows.flatMap(({ item }) => (item ? [String(item)] : []))
	);
	return rows
		.flatMap((row) => {
			const item = catalog.get(String(row.item));
			if (!item && row.kind !== KIND.received) {
				return [];
			}
			const later = row.unusual === null || row.kind < KIND.plain;
			const key: SortKey = [
				unusualFirst && later ? 1 : 0,
				row.kind,
				item?.type ?? "",
				item?.name ?? "",
				String(row.item ?? ""),
				row.unusual ?? 0,
				Number(row.shiny),
				String(row.own ?? ""),
			];
			return [{ key, row }];
		})
		.sort((a, b) => byKey(a.key, b.key))
		.map(({ row }) => row);
}
