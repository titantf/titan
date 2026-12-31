// Duplicate, the bulk actions and the one-click revert of the staff Items
// manager: what changes, what is skipped and why, and one history row per
// changed item.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import type {
	StaffItemBulkResult,
	StaffItemRecord,
} from "@hype/contracts/staff-items";

import { listCatalog } from "../../services/commerce/catalog";
import { pickRandomItem } from "../../services/inventory";
import {
	type Cast,
	call,
	changesFor,
	db,
	detailOf,
	errorCode,
	giveCopies,
	ITEMS,
	patchItem,
	savedOf,
	seedItem,
	setUpCast,
	staffLogFor,
	tearDown,
} from "../../testing/staff-items-harness";

const BULK_LIMIT_KEY_RE = /^inventory\.staff-items\.bulk:/;

let cast: Cast;

beforeAll(async () => {
	cast = await setUpCast();
}, 120_000);

afterAll(tearDown);

/** The 10 per minute bulk limit is cleared first: these tests are not about it. */
const bulk = async (body: Record<string, unknown>) => {
	await db.RateLimitModel.deleteMany({ key: BULK_LIMIT_KEY_RE });
	return await call("POST", `${ITEMS}/bulk`, { body, user: cast.root });
};

const bulkResult = async (body: Record<string, unknown>) => {
	const res = await bulk(body);
	expect(res.status).toBe(200);
	return (await res.json()) as StaffItemBulkResult;
};

const valuesOf = async (id: string) =>
	(await detailOf(id, cast.admin)).item.values;

describe("POST /items/:id/duplicate", () => {
	test("a retired draft copy: same item, ' (copy)', price 0, in no shop and no drop", async () => {
		const source = await seedItem({
			featured: true,
			function: "Item_Nuke",
			isTradable: true,
			name: "Pocket Nuke",
			price: 900,
			quality: "Sacred",
			sale: 0.1,
			sold: 12,
			type: "Consumable",
		});
		const res = await call("POST", `${ITEMS}/${source}/duplicate`, {
			user: cast.root,
		});
		expect(res.status).toBe(201);
		const { item } = (await res.json()) as { item: StaffItemRecord };
		expect(item.id).not.toBe(source);
		expect(item.values).toMatchObject({
			featured: false,
			function: "Item_Nuke",
			isTradable: true,
			name: "Pocket Nuke (copy)",
			price: 0,
			quality: "Sacred",
			sale: 0,
			type: "Consumable",
		});
		expect(item).toMatchObject({ legacyId: null, sold: 0, state: "retired" });
		expect(item.searchName).toBe("SACRED POCKET NUKE (COPY)");
		// The only other Sacred consumable is the source: the copy never drops.
		const picked = await pickRandomItem({
			quality: "Sacred",
			type: "Consumable",
		});
		expect(String(picked?._id)).toBe(source);
		const [row] = await changesFor(item.id);
		expect(row?.action).toBe("duplicate");
		expect(String(row?.sourceItemId)).toBe(source);
		expect((await staffLogFor(item.id))[0]).toContain(`from item ${source}`);
		// The source is untouched.
		expect(await valuesOf(source)).toMatchObject({
			featured: true,
			price: 900,
		});
		expect(await changesFor(source)).toHaveLength(0);
	});

	test("an unknown item is 404", async () => {
		const missing = String(new db.mongoose.Types.ObjectId());
		const res = await call("POST", `${ITEMS}/${missing}/duplicate`, {
			user: cast.root,
		});
		expect(res.status).toBe(404);
	});
});

describe("POST /items/bulk", () => {
	test("feature and unfeature: one history row per changed item, the rest skipped with a reason", async () => {
		const plain = await seedItem({ name: "Bulk Plain" });
		const already = await seedItem({ featured: true, name: "Bulk Featured" });
		const missing = String(new db.mongoose.Types.ObjectId());
		const result = await bulkResult({
			action: "feature",
			ids: [plain, already, missing],
			reason: "front page for the weekend",
		});
		expect(result.changed).toEqual([{ id: plain, name: "Bulk Plain" }]);
		expect(result.skipped).toContainEqual({
			id: already,
			name: "Bulk Featured",
			why: "already featured",
		});
		expect(result.skipped).toContainEqual({
			id: missing,
			name: "",
			why: "not found",
		});
		expect((await valuesOf(plain)).featured).toBe(true);
		const [row] = await changesFor(plain);
		expect(row).toMatchObject({
			action: "bulk",
			reason: "front page for the weekend",
		});
		expect(row?.changes).toEqual([
			{ after: true, before: false, field: "featured" },
		]);
		expect(await changesFor(already)).toHaveLength(0);
		expect((await staffLogFor(plain))[0]).toContain("bulk edited item");

		const off = await bulkResult({
			action: "unfeature",
			ids: [plain, already],
			reason: "weekend over",
		});
		expect(off.changed.map((c) => c.id).sort()).toEqual(
			[plain, already].sort()
		);
	});

	test("sale and end sale: only items the shop sells, never to a free price", async () => {
		const priced = await seedItem({ name: "Sale Priced", price: 1000 });
		const hidden = await seedItem({ name: "Sale Hidden", price: 0 });
		const gift = await seedItem({ function: "Item_Gift5", name: "Sale Gift" });
		const pack = await seedItem({
			function: "Item_ExpPack1",
			name: "Sale Pack",
			price: 300,
		});
		const cheap = await seedItem({ name: "Sale Cheap", price: 1 });
		await giveCopies(cast.member, priced, 2);
		const result = await bulkResult({
			action: "sale",
			ids: [priced, hidden, gift, cheap, pack],
			reason: "spring sale",
			sale: 0.6,
		});
		// The shop takes a sale off an EXP pack too (#311).
		expect(result.changed.map((c) => c.name).sort()).toEqual([
			"Sale Pack",
			"Sale Priced",
		]);
		expect(
			Object.fromEntries(result.skipped.map((s) => [s.id, s.why]))
		).toEqual({
			[cheap]: "the sale would make it free",
			[gift]: "gift cards, Titan+ passes and cheat codes ignore sales",
			[hidden]: "not in the shop (price 0)",
		});
		expect((await valuesOf(priced)).sale).toBe(0.6);
		const [row] = await changesFor(priced);
		expect(row).toMatchObject({ action: "bulk", ownedCopies: 2 });
		expect(row?.changes).toEqual([{ after: 0.6, before: 0, field: "sale" }]);

		const ended = await bulkResult({
			action: "endSale",
			ids: [priced, hidden],
			reason: "sale over",
		});
		expect(ended.changed.map((c) => c.id)).toEqual([priced]);
		expect((await valuesOf(priced)).sale).toBe(0);
	});

	test("retire: out of the shop, skipped when already retired", async () => {
		const one = await seedItem({ name: "Bulk Retire One" });
		const two = await seedItem({ name: "Bulk Retire Two" });
		const body = { action: "retire", ids: [one, two], reason: "event ended" };
		expect((await bulkResult(body)).changed).toHaveLength(2);
		expect((await detailOf(one, cast.admin)).item.state).toBe("retired");
		expect((await changesFor(two))[0]).toMatchObject({
			action: "retire",
			reason: "event ended",
		});
		const shop = await listCatalog({
			category: "Any",
			limit: 100,
			order: 1,
			page: 1,
			search: "Bulk Retire",
		});
		expect(shop.items).toHaveLength(0);
		const again = await bulkResult(body);
		expect(again.changed).toHaveLength(0);
		expect(again.skipped.map((s) => s.why)).toEqual([
			"already retired",
			"already retired",
		]);
	});

	test("needs a reason, a sale between 0 and 1, and at most 100 items", async () => {
		const id = await seedItem();
		expect((await bulk({ action: "feature", ids: [id] })).status).toBe(400);
		expect(
			(await bulk({ action: "sale", ids: [id], reason: "no percentage" }))
				.status
		).toBe(400);
		expect(
			(await bulk({ action: "sale", ids: [id], reason: "all of it", sale: 1 }))
				.status
		).toBe(400);
		const tooMany = Array.from({ length: 101 }, () =>
			String(new db.mongoose.Types.ObjectId())
		);
		expect(
			(await bulk({ action: "feature", ids: tooMany, reason: "too many" }))
				.status
		).toBe(400);
		expect(
			(await bulk({ action: "delete", ids: [id], reason: "no such action" }))
				.status
		).toBe(400);
		expect(await changesFor(id)).toHaveLength(0);
	});
});

describe("POST /items/:id/changes/:changeId/revert", () => {
	const revert = (
		id: string,
		changeId: string,
		body: Record<string, unknown>
	) =>
		call("POST", `${ITEMS}/${id}/changes/${changeId}/revert`, {
			body,
			user: cast.root,
		});

	test("puts the changed fields back, as a new logged change", async () => {
		const id = await seedItem({ name: "Revert Me", price: 1000 });
		const edit = await patchItem(id, cast.root, {
			name: "Wrong Name",
			price: 10,
			reason: "typo in the price",
		});
		expect(edit.status).toBe(200);
		// A later edit to another field survives the revert.
		await patchItem(id, cast.admin, { description: "Kept" });
		const { history } = await detailOf(id, cast.admin);
		const change = history.find(
			(entry) => entry.reason === "typo in the price"
		);
		expect(
			(await revert(id, change?.id ?? "", { reason: "price was wrong" })).status
		).toBe(200);
		expect(await valuesOf(id)).toMatchObject({
			description: "Kept",
			name: "Revert Me",
			price: 1000,
		});
		const [row] = await changesFor(id);
		expect(row).toMatchObject({ action: "revert", reason: "price was wrong" });
		expect(String(row?.revertOf)).toBe(change?.id ?? "");
		expect(row?.changes).toEqual([
			{ after: "Revert Me", before: "Wrong Name", field: "name" },
			{ after: 1000, before: 10, field: "price" },
		]);
		expect((await staffLogFor(id))[0]).toContain("reverted a change to item");
		// Already back: nothing to undo.
		const again = await revert(id, change?.id ?? "", { reason: "twice" });
		expect(await errorCode(again)).toBe("NOTHING_TO_REVERT");
	});

	test("an edit whose field was changed again later is not undone", async () => {
		const id = await seedItem({ name: "Undo Old", price: 500 });
		await patchItem(id, cast.root, { price: 700, reason: "first" });
		await patchItem(id, cast.root, { price: 900, reason: "second" });
		const { history } = await detailOf(id, cast.admin);
		const undo = (reason: string) =>
			revert(id, history.find((entry) => entry.reason === reason)?.id ?? "", {
				reason: "undo",
			});
		const old = await undo("first");
		expect(old.status).toBe(409);
		expect(await errorCode(old)).toBe("CHANGED_SINCE");
		expect((await valuesOf(id)).price).toBe(900);
		// The newest first, then the older one.
		expect((await undo("second")).status).toBe(200);
		expect((await undo("first")).status).toBe(200);
		expect((await valuesOf(id)).price).toBe(500);
	});

	test("a daily deal does not come back, a sale of staff does", async () => {
		const deal = await seedItem({ name: "Deal", price: 1000, sale: 0.2 });
		const own = await seedItem({ name: "Own Sale", price: 1000, sale: 0.2 });
		await db.ShopDailySaleModel.create({
			day: "2031-05-01",
			endsAt: new Date("2031-05-02T00:00:00.000Z"),
			picks: [{ itemId: deal, sale: 0.2 }],
			startsAt: new Date("2031-05-01T00:00:00.000Z"),
		});
		const undo = async (id: string) => {
			const [change] = (await detailOf(id, cast.admin)).history;
			return await revert(id, change?.id ?? "", { reason: "undo" });
		};
		for (const id of [deal, own]) {
			const edit = { price: 900, reason: "new price", sale: 0.5 };
			// biome-ignore lint/performance/noAwaitInLoops: two items in turn
			expect((await patchItem(id, cast.root, edit)).status).toBe(200);
			expect((await undo(id)).status).toBe(200);
		}
		expect(await valuesOf(deal)).toMatchObject({ price: 1000, sale: 0 });
		expect(await valuesOf(own)).toMatchObject({ price: 1000, sale: 0.2 });
	});

	test("undoing the end of a daily deal changes nothing and says so", async () => {
		const id = await seedItem({ name: "Ended Deal", price: 1000, sale: 0.3 });
		await db.ShopDailySaleModel.create({
			day: "2031-05-03",
			endsAt: new Date("2031-05-04T00:00:00.000Z"),
			picks: [{ itemId: id, sale: 0.3 }],
			startsAt: new Date("2031-05-03T00:00:00.000Z"),
		});
		await patchItem(id, cast.root, { reason: "no deal", sale: 0 });
		const [change] = (await detailOf(id, cast.admin)).history;
		const res = await revert(id, change?.id ?? "", { reason: "undo" });
		expect(await errorCode(res)).toBe("NOTHING_TO_REVERT");
		expect((await valuesOf(id)).sale).toBe(0);
	});

	test("a revert passes the same checks as an edit", async () => {
		const id = await seedItem({ isTradable: true, name: "Revert Checks" });
		const saved = await savedOf(
			await patchItem(id, cast.root, {
				isTradable: false,
				reason: "stop trading",
			})
		);
		expect(saved.changes).toHaveLength(1);
		await giveCopies(cast.member, id, 1);
		const [change] = (await detailOf(id, cast.admin)).history;
		const bare = await revert(id, change?.id ?? "", { reason: "undo" });
		expect(await errorCode(bare)).toBe("ITEM_CONFIRM_OWNED");
		expect((await revert(id, change?.id ?? "", {})).status).toBe(400);
		const ok = await revert(id, change?.id ?? "", {
			confirmOwned: true,
			reason: "undo",
		});
		expect(ok.status).toBe(200);
		expect((await valuesOf(id)).isTradable).toBe(true);
	});

	test("only edits of this item can be undone", async () => {
		const id = await seedItem({ name: "Revert Limits" });
		const other = await seedItem({ name: "Other Item" });
		await patchItem(other, cast.root, { name: "Other Renamed" });
		await call("POST", `${ITEMS}/${id}/retire`, {
			body: { reason: "to test" },
			user: cast.root,
		});
		const [retireRow] = (await detailOf(id, cast.admin)).history;
		const [otherRow] = (await detailOf(other, cast.admin)).history;
		const reason = { reason: "not allowed" };
		expect(await errorCode(await revert(id, retireRow?.id ?? "", reason))).toBe(
			"CHANGE_NOT_REVERTABLE"
		);
		expect(await errorCode(await revert(id, otherRow?.id ?? "", reason))).toBe(
			"CHANGE_NOT_FOUND"
		);
		const admin = await call(
			"POST",
			`${ITEMS}/${other}/changes/${otherRow?.id}/revert`,
			{ body: reason, user: cast.admin }
		);
		expect(admin.status).toBe(403);
	});
});
