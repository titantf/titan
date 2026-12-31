// Retire, restore, duplicate and the bulk actions of the staff Items manager.
//
// Retiring sets `StoreItem.retiredAt`. Nothing else about the item changes:
// its price, function and trade flags stay, so copies players own keep
// working (equip, use, sell back, trade, list). Readers that hand out or
// offer items skip retired ones: the shop and gift shop filters and
// predicates (commerce/items.ts: site shop, cart, buy now, the game's
// purchase and catalog), every random pick (`pickRandomItem`: chests,
// seasonal chests, crafted supply crates, fragments), loot drops, team
// contract rewards, the "newest items" line in the game, and the reward and
// Titanium pickers of the staff tools. Reward tables that already name the
// item keep granting it: the editor lists them so staff can take it out.
// A title the site hands out (a `titleKey`, #945) is never retired.
import { ignoresSale } from "@hype/contracts/sale-price";
import {
	STAFF_ITEM_FIELD_BY_KEY,
	type StaffItemFieldChange,
	type StaffItemValues,
	staffItemSalePrice,
} from "@hype/contracts/staff-item-registry";
import {
	STAFF_ITEM_BULK_MAX,
	type StaffItemBulkInput,
	type StaffItemBulkResult,
	type StaffItemRecord,
} from "@hype/contracts/staff-items";
import { cleanItemName, type mongoose, StoreItemModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { otherCurrencyOf } from "../../commerce/items";
import { saleStateOf } from "../../commerce/sale-window";
import {
	type CopiesHeld,
	type ItemActor,
	invalidateItemCaches,
	NO_COPIES,
	recordChange,
} from "./audit";
import { copiesInPlay, copiesInPlayByItem } from "./copies";
import { type StaffItemDoc, toStaffItemRecord, valuesOf } from "./dto";
import { StaffItemError, staffItemNotFound } from "./rules";
import {
	assertNotManagedTitle,
	isManagedTitle,
	MANAGED_TITLE_SKIP,
} from "./title-guard";

type ObjectId = mongoose.Types.ObjectId;

const COPY_SUFFIX = " (copy)";

/** POST /items/:id/retire and /restore. */
export async function setStaffItemRetired(
	actor: ItemActor,
	id: string,
	retired: boolean,
	reason: string
): Promise<StaffItemRecord> {
	const exists = await StoreItemModel.exists({ _id: id });
	if (!exists) {
		throw staffItemNotFound();
	}
	const owned = await copiesInPlay(exists._id as ObjectId);
	const saved = await withTransaction(async (session) => {
		const doc = await StoreItemModel.findById(id).session(session);
		if (!doc) {
			throw staffItemNotFound();
		}
		if (Boolean(doc.retiredAt) === retired) {
			throw new StaffItemError(
				409,
				retired ? "ITEM_ALREADY_RETIRED" : "ITEM_NOT_RETIRED",
				retired ? "This item is already retired." : "This item is not retired."
			);
		}
		if (retired) {
			assertNotManagedTitle(doc);
		}
		doc.retiredAt = retired ? new Date() : undefined;
		await doc.save({ session });
		await recordChange(session, actor, {
			action: retired ? "retire" : "restore",
			changes: [],
			item: { _id: doc._id, name: doc.name, quality: doc.quality },
			owned,
			reason,
		});
		return doc.toObject();
	});
	invalidateItemCaches();
	return toStaffItemRecord(saved as unknown as StaffItemDoc);
}

/**
 * POST /items/:id/duplicate: a draft copy for making variants. It starts
 * with price 0 (out of the shop) AND retired, because a copy of a consumable
 * or a trading card would otherwise join the random drop pools at once.
 * Staff set it up, then restore it.
 */
export async function duplicateStaffItem(
	actor: ItemActor,
	id: string
): Promise<StaffItemRecord> {
	const source = await StoreItemModel.findById(id).lean<StaffItemDoc>();
	if (!source) {
		throw staffItemNotFound();
	}
	const from = valuesOf(source);
	const maxName = STAFF_ITEM_FIELD_BY_KEY.name.max - COPY_SUFFIX.length;
	const values: StaffItemValues = {
		...from,
		currencyPrice: 0,
		featured: false,
		name: `${from.name.slice(0, maxName)}${COPY_SUFFIX}`,
		price: 0,
		sale: 0,
	};
	const saved = await withTransaction(async (session) => {
		const doc = new StoreItemModel({ ...values, retiredAt: new Date() });
		await doc.save({ session });
		await recordChange(session, actor, {
			action: "duplicate",
			changes: [],
			item: { _id: doc._id, name: doc.name, quality: doc.quality },
			owned: NO_COPIES,
			reason: "",
			sourceItemId: source._id,
		});
		return doc.toObject();
	});
	invalidateItemCaches();
	return toStaffItemRecord(saved as unknown as StaffItemDoc);
}

type BulkPlan =
	| { skip: string }
	| { retire: true }
	| { set: Partial<StaffItemValues> };

/** What a bulk action does to one item, or why it leaves it alone. */
export function bulkPlan(
	input: Pick<StaffItemBulkInput, "action" | "sale">,
	item: { managed?: boolean; retired: boolean; values: StaffItemValues }
): BulkPlan {
	const { values } = item;
	switch (input.action) {
		case "feature":
			return values.featured
				? { skip: "already featured" }
				: { set: { featured: true } };
		case "unfeature":
			return values.featured
				? { set: { featured: false } }
				: { skip: "not featured" };
		case "endSale":
			return values.sale > 0 ? { set: { sale: 0 } } : { skip: "not on sale" };
		case "retire":
			if (item.managed) {
				return { skip: MANAGED_TITLE_SKIP };
			}
			return item.retired ? { skip: "already retired" } : { retire: true };
		default:
			return salePlan(item, input.sale ?? 0);
	}
}

/** A bulk sale on one item, or why it leaves it alone. */
function salePlan(
	item: { retired: boolean; values: StaffItemValues },
	sale: number
): BulkPlan {
	const { values } = item;
	if (item.retired) {
		return { skip: "retired" };
	}
	if (otherCurrencyOf(values)) {
		return { skip: "priced in gems, which have no sales" };
	}
	if (values.price <= 0) {
		return { skip: "not in the shop (price 0)" };
	}
	if (saleStateOf(values) === "ended") {
		return { skip: "no longer sold" };
	}
	if (ignoresSale(values.function)) {
		return { skip: "gift cards, Titan+ passes and cheat codes ignore sales" };
	}
	if (staffItemSalePrice(values.price, sale) <= 0) {
		return { skip: "the sale would make it free" };
	}
	return values.sale === sale
		? { skip: "already at this sale" }
		: { set: { sale } };
}

const changesOf = (
	before: StaffItemValues,
	set: Partial<StaffItemValues>
): StaffItemFieldChange[] =>
	Object.entries(set).map(([field, after]) => ({
		after: after as boolean | number | string,
		before: before[field as keyof StaffItemValues],
		field: field as keyof StaffItemValues,
	}));

/**
 * POST /items/bulk (root): one action on up to STAFF_ITEM_BULK_MAX items,
 * in one transaction, with one history row and one staff log line per item
 * that changed.
 */
export async function bulkStaffItems(
	actor: ItemActor,
	input: StaffItemBulkInput
): Promise<StaffItemBulkResult> {
	const ids = [...new Set(input.ids)];
	if (ids.length === 0 || ids.length > STAFF_ITEM_BULK_MAX) {
		throw new StaffItemError(
			400,
			"BULK_SIZE",
			`Pick 1 to ${STAFF_ITEM_BULK_MAX} items.`
		);
	}
	if (input.action === "sale") {
		const sale = input.sale ?? 0;
		if (!(sale > 0 && sale < 1)) {
			throw new StaffItemError(
				400,
				"ITEM_SALE_INVALID",
				"A bulk sale is above 0% and below 100%."
			);
		}
	}
	const found = await StoreItemModel.find({ _id: { $in: ids } }, { _id: 1 })
		.lean<{ _id: ObjectId }[]>()
		.then((docs) => docs.map((doc) => doc._id));
	const held = await copiesInPlayByItem(found);
	const result = await withTransaction(async (session) => {
		const out: StaffItemBulkResult = { changed: [], skipped: [] };
		const docs = await StoreItemModel.find({ _id: { $in: ids } }).session(
			session
		);
		const seen = new Set(docs.map((doc) => String(doc._id)));
		for (const id of ids) {
			if (!seen.has(id)) {
				out.skipped.push({ id, name: "", why: "not found" });
			}
		}
		for (const doc of docs) {
			const id = String(doc._id);
			const values = valuesOf(doc.toObject() as unknown as StaffItemDoc);
			const name = cleanItemName(values.name);
			const plan = bulkPlan(input, {
				managed: isManagedTitle(doc),
				retired: Boolean(doc.retiredAt),
				values,
			});
			if ("skip" in plan) {
				out.skipped.push({ id, name, why: plan.skip });
				continue;
			}
			const owned: CopiesHeld = held.get(id) ?? NO_COPIES;
			if ("retire" in plan) {
				doc.retiredAt = new Date();
			} else {
				doc.set(plan.set);
			}
			// biome-ignore lint/performance/noAwaitInLoops: sequential writes on one transaction session
			await doc.save({ session });
			await recordChange(session, actor, {
				action: "retire" in plan ? "retire" : "bulk",
				changes: "set" in plan ? changesOf(values, plan.set) : [],
				item: { _id: doc._id, name: doc.name, quality: doc.quality },
				owned,
				reason: input.reason,
			});
			out.changed.push({ id, name });
		}
		return out;
	});
	if (result.changed.length > 0) {
		invalidateItemCaches();
	}
	return result;
}
