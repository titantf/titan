// Read side of the inventory package (inventory grid, inspect).
// Collection book: ./collection-book.ts; loadout view: ./loadout.ts; trading
// cards: ./card-list.ts.
import { isBountyHeadType } from "@hype/contracts/bounty-head-item";
import { isKeepsakeItem } from "@hype/contracts/item-schema";
import {
	BankItemModel,
	CollectionSlotModel,
	InventoryItemModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";
import { headsOnCopies } from "../bounty-heads/view";
import { copyHold, loadOwnerHold } from "../market/item-hold";
import { moveRefusals, withHold } from "../market/item-refusals";
import { staysWithOwner } from "../medals/locked";
import {
	type ItemDefView,
	isPreviewableType,
	primaryAction,
	type StoreItemLike,
	sellPrice,
	slotsForItem,
	toItemDefView,
} from "./catalog";
import { storeCatalog } from "./catalog-cache";
import { ownBookOf } from "./collection-sections";
import { copyFilters } from "./copy-filters";
import {
	type CopyMarks,
	copyMarks,
	isGiftWrap,
	ownWords,
	shownMarks,
	withRolledName,
} from "./copy-marks";
import { type CopyRow, classCopies, copyRows, type PageRow } from "./copy-rows";
import { sourceOfCopy } from "./found/known-source";
import { cmpId, compareDefs, idDirection } from "./grid-order";
import type { HistoryViewer } from "./history-players";
import { type DetailsCopy, itemDetails, type OwnState } from "./item-details";
import { BOOK_REF } from "./item-gateway-book";
import { STADIUM_REF, TRIP_REF } from "./item-gateway-trip";
import { oid } from "./owned-counts";
import { type OwnedDef, ownedStacks } from "./owned-defs";
import { type PageFilters, pageDefs } from "./page-filters";
import { hiddenPresents, hidesItem, presentView } from "./present-view";
import { type StrongestPets, strongestPets } from "./strongest-pets";
import { isWorn } from "./worn-now";
import { insideLevel, listedCopies, wrappedRow } from "./wrapped-stacks";

type ObjectId = mongoose.Types.ObjectId;
type Id = string | ObjectId;

export { RARITY_HIGH_FIRST } from "./grid-order";
export { oid, ownedCounts } from "./owned-counts";

/* ----------------------------- inventory grid ----------------------------- */

export interface InventoryRow extends ItemDefView, CopyMarks {
	/** Copies (grouped mode / loadout picker). */
	count: number;
	favourite: boolean;
	/** InventoryItem _id (first copy when grouped). */
	id: string;
	/** In the owner's collection book (#1619); sent to the owner only. */
	inBook?: boolean;
	/** This copy's level (absent when grouped or the item has no level). */
	level?: number | null;
	/** Arrived since its owner last looked (#226); sent to the owner only. */
	unseen?: boolean;
}

export interface ListInventoryInput extends PageFilters {
	/** Also count what each filter would list (the first page asks). */
	facets?: boolean;
	limit: number;
	order: number;
	page: number;
	/** Grouped: the presents from others too, each on its own, on top (#1624). */
	presents?: boolean;
	/** Only the copies their owner has not looked at yet (#226). */
	unseen?: boolean;
}

interface PageQuery {
	match: Record<string, unknown>;
	order: number;
	skip: number;
	take: number;
}

/**
 * The copies `ids` on top of a page, in that order, as rows (what is inside a
 * present is hidden later), and the part of the page left for the rest.
 */
async function topRows(
	ids: ObjectId[],
	q: PageQuery
): Promise<{ rest: PageQuery; rows: PageRow[] }> {
	const skip = Math.max(0, q.skip - ids.length);
	const end = Math.max(0, q.skip + q.take - ids.length);
	const rest = { ...q, skip, take: end - skip };
	const wanted = ids.slice(q.skip, q.skip + q.take);
	if (wanted.length === 0) {
		return { rest, rows: [] };
	}
	const copies = await classCopies(
		{ _id: { $in: wanted }, userId: q.match.userId },
		null,
		-1,
		0,
		wanted.length
	);
	const place = new Map(wanted.map((id, at) => [String(id), at]));
	const catalog = await storeCatalog(
		copies.map(({ itemId }) => String(itemId))
	);
	const rows = copyRows(copies, catalog).sort(
		(a, b) => (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0)
	);
	return { rest, rows };
}

/**
 * Grouped mode: one row per definition, Unusual effect and Shiny mark, and one for the
 * presents with that inside, identified by its oldest copy. `q.match` finds
 * the plain copies; `best` puts the items with the strongest pets first.
 */
async function groupedPage(
	defs: OwnedDef[],
	best: StrongestPets["best"],
	q: PageQuery
): Promise<{ rows: PageRow[]; total: number }> {
	const dir = idDirection(q.order);
	defs.sort(
		(a, b) =>
			(best.get(b.item.id) ?? 0) - (best.get(a.item.id) ?? 0) ||
			compareDefs(q.order, a.item, b.item) ||
			cmpId(a.firstId, b.firstId) * dir
	);
	const page = defs.slice(q.skip, q.skip + q.take);
	const plain = page.filter((d) => d.favourite === undefined);
	const [ids, heads] = await Promise.all([
		plain.length > 0
			? InventoryItemModel.distinct("itemId", {
					...q.match,
					favourite: true,
					itemId: { $in: plain.map((d) => oid(d.item.id)) },
				})
			: [],
		headsOnCopies(
			page.flatMap((d) => (isBountyHeadType(d.item.type) ? [d.firstId] : []))
		),
	]);
	const favourites = new Set(ids.map(String));
	const rows = page.map((d) =>
		d.wrapped
			? wrappedRow(d.wrapped, d.item)
			: {
					bountyHead: heads.get(d.firstId) ?? null,
					count: d.count,
					favourite: d.favourite ?? favourites.has(d.item.id),
					id: d.firstId,
					item: d.item,
					shiny: d.shiny,
					unusual: d.effect ?? null,
				}
	);
	return { rows, total: defs.length };
}

/** Definitions with equal sort keys, in order (their copies interleave by _id). */
function tieClasses(defs: OwnedDef[], order: number): OwnedDef[][] {
	defs.sort((a, b) => compareDefs(order, a.item, b.item));
	const classes: OwnedDef[][] = [];
	for (const def of defs) {
		const last = classes.at(-1);
		const head = last?.[0];
		if (last && head && compareDefs(order, head.item, def.item) === 0) {
			last.push(def);
		} else {
			classes.push([def]);
		}
	}
	return classes;
}

/**
 * One row per copy: walk the tie classes to the requested window and read
 * only the copies inside it (definitions entirely on the page in one query,
 * partially covered classes with skip/limit on their index range).
 */
async function copiesPage(
	defs: OwnedDef[],
	q: PageQuery & { filtered: boolean }
): Promise<{ rows: PageRow[]; total: number }> {
	const dir = idDirection(q.order);
	const classes = tieClasses(defs, q.order);
	const end = q.skip + q.take;
	const reads: Promise<CopyRow[]>[] = [];
	const whole: string[] = [];
	let offset = 0;
	for (const cls of classes) {
		const size = cls.reduce((n, d) => n + d.count, 0);
		const from = Math.max(q.skip, offset);
		const to = Math.min(end, offset + size);
		if (from < to) {
			const ids = cls.map((d) => d.item.id);
			if (from === offset && to === offset + size && cls.length === 1) {
				whole.push(...ids);
			} else {
				// Every owned, listed definition in one class: no id filter needed.
				const all = !q.filtered && classes.length === 1;
				reads.push(
					classCopies(q.match, all ? null : ids, dir, from - offset, to - from)
				);
			}
		}
		offset += size;
	}
	if (whole.length > 0) {
		reads.push(classCopies(q.match, whole, dir, 0, end - q.skip));
	}
	const rows = copyRows(
		(await Promise.all(reads)).flat(),
		new Map(defs.map((d) => [d.item.id, d.item]))
	);
	rows.sort(
		(a, b) => compareDefs(q.order, a.item, b.item) || cmpId(a.id, b.id) * dir
	);
	return { rows, total: offset };
}

const isOwn = (ownerId: Id, viewer: HistoryViewer | null): boolean =>
	viewer !== null && String(viewer.id) === String(ownerId);

/** Only the owner is told which of their copies are new (#226). */
const newMark = (
	row: { unseen?: boolean | null },
	ownerId: Id,
	viewer: HistoryViewer | null
) => (row.unseen && isOwn(ownerId, viewer) ? { unseen: true } : {});

/** load_inventory_items.php as a paginated JSON list (`viewer`: gift givers). */
export async function listInventory(
	userId: Id,
	asked: ListInventoryInput,
	viewer: HistoryViewer | null = null
) {
	const owner = oid(userId);
	// The book is the owner's own: nobody else filters by it or sees a mark.
	const isOwner = isOwn(owner, viewer);
	const filters = { ...asked, book: isOwner ? asked.book : undefined };
	const [ownBook, presents] = await Promise.all([
		isOwner ? ownBookOf(owner) : null,
		hiddenPresents(owner, filters, viewer),
	]);
	const input = { ...filters, ownBook };
	const base: Record<string, unknown> & { userId: ReturnType<typeof oid> } = {
		...presents.match,
		userId: owner,
	};
	// Quick sell / quick delete only show unfavourited items with a price.
	if (input.mode === "sell" || input.mode === "delete") {
		base.favourite = false;
		// Nor what the shop pays nothing for: a copy that cost nothing (#4271).
		Object.assign(
			base,
			input.mode === "sell" && {
				noResale: { $ne: true },
				paidPrice: { $ne: 0 },
			}
		);
	}
	if (input.unseen) {
		base.unseen = true;
	}
	const { facets, match } = await copyFilters(base, input);
	const found = await ownedStacks(match, input, viewer);
	const { owned, plain, stacks } = found;
	const grouped = input.mode === "group";
	const readPage = async () => {
		const defs = pageDefs(owned, input);
		const copies = grouped
			? match
			: listedCopies(match, input, stacks, found.own);
		const pets = await strongestPets(defs, copies, input.order, grouped);
		const onTop = [
			...presents.onTop.toSorted((a, b) => cmpId(String(b), String(a))),
			...pets.ids,
		];
		const { rest, rows: top } = await topRows(onTop, {
			match: grouped ? plain : copies,
			order: input.order,
			skip: (input.page - 1) * input.limit,
			take: input.limit,
		});
		const page = grouped
			? await groupedPage(pets.rest, pets.best, rest)
			: await copiesPage(pets.rest, {
					...rest,
					filtered: found.orphans || pets.rest.length < owned.length,
				});
		const rows = [...top, ...page.rows];
		const styled = { items: rows.map((row) => row.item), ownerId: owner };
		const marks = await copyMarks(rows, viewer, grouped ? null : styled);
		return { marks, rows, total: onTop.length + page.total };
	};
	const [{ marks, rows, total }, counted] = await Promise.all([
		readPage(),
		input.facets ? facets(owned, presents.count) : null,
	]);
	const items: InventoryRow[] = rows.map((row, index) => ({
		...withRolledName(
			presentView(toItemDefView(row.item), marks[index]?.wrap),
			marks[index]
		),
		count: row.count,
		favourite: row.favourite,
		id: row.id,
		...(ownBook?.collected.has(row.item.id) && !hidesItem(marks[index]?.wrap)
			? { inBook: true }
			: {}),
		...shownMarks(marks[index]),
		...insideLevel(row, marks[index]?.wrap),
		...newMark(row, userId, viewer),
	}));
	return {
		...(counted ? { facets: counted } : {}),
		items,
		limit: input.limit,
		page: input.page,
		pages: Math.max(1, Math.ceil(total / input.limit)),
		total,
	};
}

/** Total items + backpack size for the header. */
export async function inventorySummary(userId: Id) {
	const [total, held] = await Promise.all([
		InventoryItemModel.countDocuments({ userId }),
		// Copies a game, a giveaway, the lottery or a mystery box holds. The ones
		// in the player's own collection book are not among them (#1821), nor
		// are the ones they gave to the prize pool of their guild (#6339).
		BankItemModel.countDocuments({
			deleted: false,
			locked: true,
			"lockRef.refType": {
				$nin: [BOOK_REF, STADIUM_REF, TRIP_REF, "GuildPool"],
			},
			userId,
		}),
	]);
	return { held, total };
}

/* --------------------------------- inspect -------------------------------- */

/** The viewer owns the copy and has the item in their collection book. */
const inOwnBook = async (
	{ itemId, userId }: { itemId: Id; userId: Id },
	viewer: HistoryViewer | null
): Promise<boolean> =>
	isOwn(userId, viewer) &&
	(await CollectionSlotModel.exists({ itemId, userId })) !== null;

/** The delete lock, and `refusals` when there are some; a present tells neither. */
function refusalsOf(
	item: Parameters<typeof moveRefusals>[0],
	hold: Parameters<typeof withHold>[1]
) {
	const refusals = withHold(moveRefusals(item), hold, true);
	return { keepsake: isKeepsakeItem(item), ...(refusals && { refusals }) };
}

/** How a copy was earned, its hold (#483) and whether it is worn, for its owner only. */
async function ownState(
	row: { heldUntil?: Date | null } & Parameters<typeof isWorn>[0],
	viewer: HistoryViewer | null
): Promise<OwnState> {
	if (!isOwn(row.userId, viewer)) {
		return { hold: null, worn: false };
	}
	const [earned, hold, worn] = await Promise.all([
		sourceOfCopy(row._id, row.userId),
		loadOwnerHold(row.userId),
		isWorn(row),
	]);
	return { earned, hold: copyHold(hold, row), worn };
}

export async function inspectItem(
	inventoryId: Id,
	viewer: HistoryViewer | null = null
) {
	const row = await InventoryItemModel.findById(inventoryId).lean();
	if (!row) {
		return null;
	}
	const item = await StoreItemModel.findById(row.itemId).lean();
	if (!item) {
		return null;
	}
	const styled = { items: [item], ownerId: row.userId };
	const [marks] = await copyMarks([row], viewer, styled);
	const hidden = hidesItem(marks?.wrap);
	const view = withRolledName(
		presentView(toItemDefView(item as StoreItemLike), marks?.wrap),
		marks
	);
	const inBook = !hidden && (await inOwnBook(row, viewer));
	const own = await ownState(row, viewer);
	return {
		actions: {
			equipSlots: slotsForItem(view),
			marketLocked: staysWithOwner(view),
			preview: isPreviewableType(view.type),
			primary: hidden || isGiftWrap(view) ? null : primaryAction(view),
			...(hidden ? {} : refusalsOf(item, own.hold)),
			sellable: !hidden && sellPrice(item, row.paidPrice) > 0,
			sellPrice: hidden ? 0 : sellPrice(item, row.paidPrice),
		},
		details: await itemDetails(
			item as StoreItemLike,
			row as DetailsCopy,
			viewer,
			own
		),
		item: {
			...view,
			count: 1,
			...ownWords(marks),
			favourite: row.favourite,
			gift: marks?.gift ?? null,
			head: marks?.head ?? null,
			id: String(row._id),
			...(inBook ? { inBook } : {}),
			level: marks?.level ?? null,
			paint: marks?.paint ?? null,
			serial: marks?.serial ?? null,
			styles: marks?.styles ?? null,
			...(marks?.titleKey ? { titleKey: marks.titleKey } : {}),
			titleSize: marks?.titleSize ?? null,
			unusual: marks?.unusual ?? null,
			wear: marks?.wear ?? null,
			wrap: marks?.wrap ?? null,
			...newMark(row, row.userId, viewer),
		} satisfies InventoryRow,
		ownerId: String(row.userId),
	};
}
