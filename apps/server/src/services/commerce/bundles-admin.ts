// Shop bundles, staff side (#314): make a bundle of any items the shop sells,
// change it, or switch it off. There is no delete: a bundle that is off is not
// in the shop, and its page and its purchases stay explained. Every change
// writes a staff log row in the same transaction. Selling: ./bundles.ts.
//
// The bundle of a profile theme (./theme-bundles.ts) always holds the theme's
// own set, so staff change its name, text and price but not its items.
import {
	type AdminBundle,
	BUNDLE_LIMITS,
	type BundleEdit,
	type BundleInput,
	type BundleItemSearch,
} from "@hype/contracts/shop-bundles";
import { isSiteLookType } from "@hype/contracts/site-items";
import { itemSearchFilter, ShopBundleModel, StoreItemModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { nowText, sameValue, unseenOf } from "../../lib/unseen-changes";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { invalidateItemCaches } from "../inventory/staff-items/audit";
import {
	type BundleRow,
	bundleProblem,
	byShelfOrder,
	type LoadedBundle,
	loadBundles,
	plainQuote,
} from "./bundles";
import { CommerceError, isDuplicateKey } from "./errors";
import {
	cleanItemName,
	isShopItem,
	itemRefFilter,
	type StoreItemLean,
	salePrice,
	shopCatalogFilter,
} from "./items";
import { changedMeanwhile } from "./settings-conflict";
import { sortBy } from "./sort";
import type { ClientSession } from "./types";

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

const itemRow = (item: StoreItemLean) => ({
	id: String(item._id),
	image: item.image ?? "",
	name: cleanItemName(item.name),
	price: isShopItem(item) ? salePrice(item.price ?? 0, item.sale) : null,
	quality: item.quality ?? "Common",
	type: item.type ?? "",
});

function toAdminBundle(bundle: LoadedBundle): AdminBundle {
	const { items, row } = bundle;
	return {
		active: row.active,
		description: row.description ?? "",
		fullPrice: plainQuote(bundle).fullPrice,
		id: String(row._id),
		items: items.map(({ item, quantity }) => ({ ...itemRow(item), quantity })),
		name: row.name,
		price: row.price,
		problem: bundleProblem(bundle),
		slug: row.slug,
		theme: row.theme ?? null,
	};
}

/** GET /admin/bundles: every bundle, also those that are off or broken. */
export const listAdminBundles = async (): Promise<AdminBundle[]> =>
	(await loadBundles({}))
		.sort((a, b) => byShelfOrder(a.row, b.row))
		.map(toAdminBundle);

/** GET /admin/bundles/items: search (3+ characters) what the shop sells. */
export async function searchBundleItems(
	query: string
): Promise<BundleItemSearch> {
	const q = query.trim();
	if (q.length < 3) {
		return { items: [] };
	}
	const rows = await StoreItemModel.find({
		$and: [shopCatalogFilter, itemSearchFilter(q)],
	})
		.sort(sortBy(["name", 1], ["_id", 1]))
		.limit(30)
		.lean<StoreItemLean[]>();
	return { items: rows.filter(isShopItem).map(itemRow) };
}

const refuse = (code: string, message: string) =>
	new CommerceError(400, code, message);

/** The items staff asked for, checked: what a bundle may hold. */
async function checkedItems(
	input: BundleInput["items"],
	session?: ClientSession
): Promise<LoadedBundle["items"]> {
	const units = input.reduce((sum, { quantity }) => sum + quantity, 0);
	if (units > BUNDLE_LIMITS.units) {
		throw refuse(
			"BUNDLE_TOO_BIG",
			`A bundle gives at most ${BUNDLE_LIMITS.units} copies in all`
		);
	}
	const found: { item: StoreItemLean | null; quantity: number }[] = [];
	for (const { itemId, quantity } of input) {
		// biome-ignore lint/performance/noAwaitInLoops: a transaction takes one query at a time
		const item = await StoreItemModel.findOne(itemRefFilter(itemId), null, {
			session,
		}).lean<StoreItemLean>();
		found.push({ item, quantity });
	}
	const seen = new Set<string>();
	return found.map(({ item, quantity }) => {
		if (!item) {
			throw new CommerceError(404, "ITEM_NOT_FOUND", "An item does not exist");
		}
		const name = cleanItemName(item.name);
		if (!isShopItem(item)) {
			throw refuse("NOT_PURCHASABLE", `${name} is not sold in the shop`);
		}
		if (seen.has(String(item._id))) {
			throw refuse("DUPLICATE_ITEM", `${name} is in the bundle twice`);
		}
		seen.add(String(item._id));
		if (quantity > 1 && isSiteLookType(item.type)) {
			throw refuse("ONE_LOOK", `${name} is a look: one copy is all it takes`);
		}
		return { item, quantity };
	});
}

/** A bundle saves money, or it is not one. */
function assertSaves(price: number, items: LoadedBundle["items"]): void {
	const full = items.reduce(
		(sum, { item, quantity }) => sum + (item.price ?? 0) * quantity,
		0
	);
	if (price >= full) {
		throw refuse(
			"NO_SAVING",
			`The bundle must cost less than its items one by one (${dollars(full)})`
		);
	}
}

/**
 * The address of a new bundle. "theme-…" is kept for the bundles of themes; a
 * name without a Latin letter or a number gets the plain word.
 */
export function bundleSlug(name: string): string {
	const slug = name
		.normalize("NFKD")
		.replace(/\p{M}+/gu, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/gu, "-")
		.replace(/^-+|-+$/gu, "");
	return slug.startsWith("theme-") || slug === "" || slug === "theme"
		? `set-${slug || "bundle"}`
		: slug;
}

const nameTaken = (cause?: unknown) =>
	new CommerceError(
		409,
		"BUNDLE_EXISTS",
		"There is a bundle with this name. Pick another name.",
		{ cause }
	);

/**
 * The address for a new bundle called `name`. Refused only when a bundle has
 * that name now: an address can be taken by another name too, of a bundle that
 * was renamed or has no Latin letter (#5323), and then it gets a number.
 */
async function freeSlug(name: string): Promise<string> {
	const bundles = await ShopBundleModel.find({}, { name: 1, slug: 1 }).lean<
		{ name: string; slug: string }[]
	>();
	const wanted = name.toLowerCase();
	if (bundles.some((bundle) => bundle.name.toLowerCase() === wanted)) {
		throw nameTaken();
	}
	const taken = new Set(bundles.map((bundle) => bundle.slug));
	const first = bundleSlug(name);
	let slug = first;
	for (let n = 2; taken.has(slug); n += 1) {
		slug = `${first}-${n}`;
	}
	return slug;
}

const contentsOf = (items: LoadedBundle["items"]) =>
	items
		.map(({ item, quantity }) => `${quantity}× ${cleanItemName(item.name)}`)
		.join(", ");

const stored = ({ active, description, name, price }: BundleInput) => ({
	active,
	description,
	name,
	price,
});

const storedItems = (items: LoadedBundle["items"]) =>
	items.map(({ item, quantity }) => ({ itemId: item._id, quantity }));

/** POST /admin/bundles. */
export async function createBundle(
	actor: StaffActor,
	input: BundleInput
): Promise<AdminBundle[]> {
	const items = await checkedItems(input.items);
	assertSaves(input.price, items);
	const slug = await freeSlug(input.name);
	try {
		await withTransaction(async (session) => {
			await ShopBundleModel.create(
				[{ ...stored(input), items: storedItems(items), slug, theme: null }],
				{ session }
			);
			await logStaffAction(
				actor,
				`made the shop bundle "${input.name}" for ${dollars(input.price)}: ${contentsOf(items)}`,
				{ session }
			);
		});
	} catch (error) {
		// Somebody saved the same new bundle in this moment.
		if (isDuplicateKey(error)) {
			throw nameTaken(error);
		}
		throw error;
	}
	invalidateItemCaches();
	return await listAdminBundles();
}

const itemsAsSent = ({ items }: LoadedBundle): BundleInput["items"] =>
	items.map(({ item, quantity }) => ({ itemId: String(item._id), quantity }));

/** Staff sent the items the bundle has already, as the editor lists them. */
const sameItems = (
	input: BundleInput["items"],
	{ items }: LoadedBundle
): boolean =>
	input.length === items.length &&
	items.every(({ item, quantity }, i) => {
		const sent = input[i];
		return (
			sent?.quantity === quantity &&
			[String(item._id), String(item.legacyId)].includes(String(sent.itemId))
		);
	});

/** What staff can change of a bundle besides its items. */
const valuesOf = (row: BundleRow) => ({
	active: row.active,
	description: row.description ?? "",
	name: row.name,
	price: row.price,
});

/** "Price is now $9.00": what a refused save says of a field. */
function fieldNow(field: string, { items, row }: LoadedBundle): string {
	const texts: Record<string, [label: string, value: string]> = {
		active: ["On sale in the shop", row.active ? "on" : "off"],
		description: ["Description", row.description || "empty"],
		items: ["The set of items", contentsOf(items) || "empty"],
		name: ["Name", row.name],
		price: ["Price", dollars(row.price)],
	};
	const [label, value] = texts[field] ?? [field, ""];
	return nowText(label, value);
}

/**
 * Refuse a save that would replace what somebody else changed after the form
 * opened (#5850). Without `seen` (an older page) nothing is checked.
 */
function assertSeen(
	before: LoadedBundle,
	{ items: sent, seen, ...fields }: BundleEdit
): void {
	if (!seen) {
		return;
	}
	const now: Record<string, unknown> = valuesOf(before.row);
	const changes = Object.entries(fields)
		.map(([field, after]) => ({
			after: after as unknown,
			before: now[field],
			field,
		}))
		.filter((change) => !sameValue(change.after, change.before));
	if (sent && !before.row.theme && !sameItems(sent, before)) {
		changes.push({ after: sent, before: itemsAsSent(before), field: "items" });
	}
	const unseen = unseenOf(changes, seen);
	if (unseen.length > 0) {
		throw changedMeanwhile(
			"This bundle changed after you opened it",
			unseen.map(({ field }) => fieldNow(field, before)),
			Object.fromEntries(unseen.map((change) => [change.field, change.before]))
		);
	}
}

/** What a change does, part by part; empty when it does nothing. */
function changesOf(
	row: BundleRow,
	next: Omit<BundleInput, "items">,
	items: LoadedBundle["items"]
): string {
	const sameContents =
		items.length === row.items.length &&
		row.items.every(
			({ itemId, quantity }, i) =>
				String(items[i]?.item._id) === String(itemId) &&
				items[i]?.quantity === quantity
		);
	return [
		next.name === row.name ? "" : `name "${next.name}"`,
		next.description === (row.description ?? "") ? "" : "a new description",
		next.active === row.active ? "" : `switched ${next.active ? "on" : "off"}`,
		next.price === row.price
			? ""
			: `${dollars(row.price)} → ${dollars(next.price)}`,
		sameContents ? "" : contentsOf(items),
	]
		.filter(Boolean)
		.join(", ");
}

/**
 * PUT /admin/bundles/:id. What is not sent stays as it is stored now, and the
 * whole result is checked (#5052). The address stays, whatever the new name.
 * Items that change are always checked and stored, also when the bundle is off.
 * With `seen` a field that somebody else changed meanwhile refuses the save.
 */
export async function updateBundle(
	actor: StaffActor,
	id: string,
	{ items: sent, seen, ...fields }: BundleEdit
): Promise<AdminBundle[]> {
	await withTransaction(async (session) => {
		const [before] = await loadBundles({ _id: id }, session);
		if (!before) {
			throw new CommerceError(404, "BUNDLE_NOT_FOUND", "No such bundle");
		}
		assertSeen(before, { ...fields, items: sent, seen });
		const { row } = before;
		const next = { ...valuesOf(row), ...fields };
		// Switching off must work even when an item in it can no longer be sold.
		const keep =
			Boolean(row.theme) ||
			(!next.active && (!sent || sameItems(sent, before)));
		const items = keep
			? before.items
			: await checkedItems(sent ?? itemsAsSent(before), session);
		if (next.active) {
			assertSaves(next.price, items);
		}
		// A deleted item is not in `before.items`: kept items are no change.
		const changes = changesOf(
			keep ? { ...row, items: storedItems(items) } : row,
			next,
			items
		);
		if (!changes) {
			return;
		}
		await ShopBundleModel.updateOne(
			{ _id: row._id },
			{ $set: { ...fields, ...(keep ? {} : { items: storedItems(items) }) } },
			{ session }
		);
		await logStaffAction(
			actor,
			`changed the shop bundle "${row.name}": ${changes}`,
			{ session }
		);
	});
	invalidateItemCaches();
	return await listAdminBundles();
}
