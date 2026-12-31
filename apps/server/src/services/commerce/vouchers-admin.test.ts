// Shop vouchers, staff side (#202): what can be made, ending one for good,
// and the list.
import { describe, expect, test } from "bun:test";

import type {
	VoucherCreate,
	VoucherListQuery,
} from "@hype/contracts/vouchers-admin";
import { ServerLogModel, VoucherModel } from "@hype/db";

import { makeItem, race, setupTestDb } from "./test-helpers";
import { createVoucher, endVoucher, listVouchers } from "./vouchers-admin";

setupTestDb("vouchers-admin");

const staff = { id: "a".repeat(24), name: "Staff" };
const input = (over: Partial<VoucherCreate> = {}): VoucherCreate => ({
	code: "SPRING",
	itemIds: [],
	kind: "percent",
	name: "Spring",
	uses: 0,
	validSeconds: 604_800,
	value: 10,
	...over,
});
const list = (over: Partial<VoucherListQuery> = {}) =>
	listVouchers({ limit: 25, page: 1, q: "", show: "all", ...over });

describe("making a voucher", () => {
	test("a code belongs to one voucher for good, in any letter case", async () => {
		const { failed, ok } = await race(3, () =>
			createVoucher(input({ code: "ONCE" }), staff)
		);
		expect(ok).toHaveLength(1);
		expect(failed.map((error) => (error as { code: string }).code)).toEqual([
			"VOUCHER_EXISTS",
			"VOUCHER_EXISTS",
		]);
		await endVoucher(ok[0]?.id ?? "", "Test", staff);
		await expect(
			createVoucher(input({ code: "once" }), staff)
		).rejects.toMatchObject({ code: "VOUCHER_EXISTS" });
	});

	test("an item is one voucher at a time", async () => {
		const itemId = await makeItem();
		const slip = input({ code: undefined, itemId, name: "Slip" });
		const first = await createVoucher(slip, staff);
		expect(first).toMatchObject({ code: null, item: { id: itemId } });
		await expect(createVoucher(slip, staff)).rejects.toMatchObject({
			code: "VOUCHER_EXISTS",
		});
		await endVoucher(first.id, "Test", staff);
		const second = await createVoucher(slip, staff);
		expect(second.state).toBe("live");
	});

	test("an item whose voucher ran out can be a voucher again", async () => {
		const itemId = await makeItem();
		const slip = input({ code: undefined, itemId, name: "Ran out" });
		const first = await createVoucher(slip, staff);
		await VoucherModel.updateOne(
			{ _id: first.id },
			{ expiresAt: new Date(Date.now() - 60_000) }
		);
		// Two at once: still one voucher at a time.
		const { failed, ok } = await race(2, () => createVoucher(slip, staff));
		expect(ok).toHaveLength(1);
		expect(failed).toHaveLength(1);
		expect(ok[0]?.state).toBe("live");
		// Nobody ended the old one: the list still says that it ran out.
		const { items } = await list({ q: "Ran out", show: "over" });
		expect(items.map(({ id, state }) => ({ id, state }))).toEqual([
			{ id: first.id, state: "expired" },
		]);
	});

	test("it counts only for items the shop sells", async () => {
		const [sold, free, retired] = await Promise.all([
			makeItem(),
			makeItem({ price: 0 }),
			makeItem({ retiredAt: new Date() }),
		]);
		const made = await createVoucher(
			input({ code: "SOLD", itemIds: [sold, sold] }),
			staff
		);
		expect(made.items.map(({ id }) => id)).toEqual([sold]);
		await expect(
			createVoucher(input({ code: "FREE", itemIds: [sold, free] }), staff)
		).rejects.toMatchObject({ code: "VOUCHER_ITEM_NOT_SOLD" });
		await expect(
			createVoucher(input({ code: undefined, itemId: retired }), staff)
		).rejects.toMatchObject({ code: "ITEM_NOT_FOUND" });
	});
});

describe("ending and listing", () => {
	test("ending twice ends it once and logs one line", async () => {
		const { id } = await createVoucher(input({ code: "LOGGED" }), staff);
		const logged = () => ServerLogModel.countDocuments({});
		const before = await logged();
		expect((await endVoucher(id, "Wrong price", staff)).state).toBe("ended");
		expect((await endVoucher(id, "Wrong price", staff)).state).toBe("ended");
		expect(await logged()).toBe(before + 1);
		await expect(
			endVoucher("b".repeat(24), "Test", staff)
		).rejects.toMatchObject({ code: "VOUCHER_NOT_FOUND" });
	});

	test("the list finds by code and name and splits live from over", async () => {
		const [live, spent] = await Promise.all([
			createVoucher(input({ code: "LIST-A", name: "Autumn deal" }), staff),
			createVoucher(input({ code: "LIST-B", name: "Winter", uses: 1 }), staff),
		]);
		await VoucherModel.updateOne({ _id: spent.id }, { used: 1 });
		const ids = async (over: Partial<VoucherListQuery>) =>
			(await list(over)).items.map(({ id }) => id).sort();
		expect(await ids({ q: "list-" })).toEqual([live.id, spent.id].sort());
		expect(await ids({ q: "tumn" })).toEqual([live.id]);
		expect(await ids({ q: "list-", show: "live" })).toEqual([live.id]);
		expect(await ids({ q: "list-", show: "over" })).toEqual([spent.id]);
		expect((await list({ q: "LIST-B" })).items[0]?.state).toBe("used-up");
	});
});
