// Regressions for the parity2 / admin review (r5), audited staff actions:
// the Challenge Factory value caps, type-scoped order queue actions, the
// specific audit entries (stock, help topics) and the read-only preview.
import { beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
	ChallengeCategoryModel,
	COMMUNITY_EVENT_CATEGORY_LEGACY_ID,
	ExchangeOrderModel,
	HelpCategoryModel,
	LawModuleModel,
	ServerLogModel,
	StockModel,
	StoreItemModel,
} from "@hype/db";

import { loadParityAdminSuite } from "./parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();

const PACK_RE = /created challenge pack/u;
const ORDER_RE = /exchange order/u;
const STOCK_RE = /stock/u;
const TOPIC_RE = /deleted help topic/u;

describe("Challenge Factory caps (admin-01)", () => {
	let categoryId = "";
	let giftId = "";
	let hatId = "";
	beforeAll(async () => {
		const category = await ChallengeCategoryModel.create({
			legacyId: COMMUNITY_EVENT_CATEGORY_LEGACY_ID,
			name: "Community events",
		});
		categoryId = String(category._id);
		await LawModuleModel.create({ code: "kill" });
		const gift = await StoreItemModel.create({
			function: "Item_Gift10",
			name: "$10 Gift Card",
			price: 1000,
			quality: "Uncommon",
			type: "Miscellaneous",
		});
		giftId = String(gift._id);
		const hat = await StoreItemModel.create({
			name: "Factory Hat",
			price: 100,
			quality: "Common",
			type: "Miscellaneous",
		});
		hatId = String(hat._id);
	});

	const pack = (over: Record<string, unknown>) => ({
		categoryId,
		code: `EVT${randomUUID().slice(0, 6)}`,
		name: "Event pack",
		rewards: [{ itemId: hatId, quantity: 1 }],
		uses: 10,
		...over,
	});

	test("mods cannot attach value items, large quantities or unlimited uses", async () => {
		const gift = await call("POST", "/api/challenges/factory/sets", {
			body: pack({ rewards: [{ itemId: giftId, quantity: 1 }] }),
			user: staff.mod,
		});
		expect(gift.status).toBe(403);
		const many = await call("POST", "/api/challenges/factory/sets", {
			body: pack({ rewards: [{ itemId: hatId, quantity: 6 }] }),
			user: staff.mod,
		});
		expect(many.status).toBe(400);
		const unlimited = await call("POST", "/api/challenges/factory/sets", {
			body: pack({ uses: 0 }),
			user: staff.mod,
		});
		expect(unlimited.status).toBe(400);
		const search = (await (
			await call("GET", "/api/challenges/factory/items?q=Gift", {
				user: staff.mod,
			})
		).json()) as { items: unknown[] };
		expect(search.items).toHaveLength(0);
	});

	test("a valid mod pack is audited with code, uses and rewards; root may attach gift cards", async () => {
		const body = pack({ rewards: [{ itemId: hatId, quantity: 5 }] });
		const ok = await call("POST", "/api/challenges/factory/sets", {
			body,
			user: staff.mod,
		});
		expect(ok.status).toBe(201);
		const log = await ServerLogModel.findOne({
			actorId: staff.mod.id,
			message: PACK_RE,
		}).lean();
		expect(log?.message).toContain(String(body.code).toUpperCase());
		expect(log?.message).toContain("10 uses");
		expect(log?.message).toContain("5 × Factory Hat");

		const rootPack = await call("POST", "/api/challenges/factory/sets", {
			body: pack({ rewards: [{ itemId: giftId, quantity: 50 }], uses: 0 }),
			user: staff.root,
		});
		expect(rootPack.status).toBe(201);
	});
});

describe("order queue actions (admin-04)", () => {
	test("a queue row only changes orders of its type, audited with ids", async () => {
		const player = await makeUser("user");
		const withdraw = await ExchangeOrderModel.create({
			amount: 9,
			gemsSpent: 1000,
			type: "Withdraw Gems",
			userId: player.id,
		});
		const keys = await ExchangeOrderModel.create({
			amount: 2,
			type: "Buy Keys",
			userId: player.id,
		});
		const preview = (await (
			await call(
				"GET",
				`/api/commerce/admin/orders/preview?action=refund&userId=${player.id}&type=${encodeURIComponent("Withdraw Gems")}`,
				{ user: staff.admin }
			)
		).json()) as { count: number; refundGems: number };
		expect(preview).toMatchObject({ count: 1, refundGems: 1000 });

		const res = await call("POST", "/api/commerce/admin/orders/refund", {
			body: { type: "Withdraw Gems", userId: player.id },
			user: staff.admin,
		});
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ refundedGems: 1000, updated: 1 });
		expect(
			(await ExchangeOrderModel.findById(withdraw._id).lean())?.status
		).toBe("refunded");
		expect((await ExchangeOrderModel.findById(keys._id).lean())?.status).toBe(
			"pending"
		);
		const log = await ServerLogModel.findOne({
			actorId: staff.admin.id,
			message: ORDER_RE,
		}).lean();
		expect(log?.message).toContain(String(withdraw._id));
		expect(log?.message).toContain("refunded 1000 gems");
	});
});

describe("specific audit entries (admin-05) and read-only preview (admin-06)", () => {
	test("stock changes log old → new", async () => {
		await StockModel.create({ priceCents: 200, quantity: 5, type: "key" });
		const res = await call("PUT", "/api/commerce/admin/stock", {
			body: { quantity: 9, type: "key" },
			user: staff.admin,
		});
		expect(res.status).toBe(200);
		const log = await ServerLogModel.findOne({
			actorId: staff.admin.id,
			message: STOCK_RE,
		}).lean();
		expect(log?.message).toContain("quantity 5 → 9");
	});

	test("help topic delete needs a reason and names the topic", async () => {
		const topic = await HelpCategoryModel.create({ name: "Old topic" });
		const noReason = await call(
			"DELETE",
			`/api/support/admin/help/categories/${topic._id}`,
			{ body: {}, user: staff.admin }
		);
		expect(noReason.status).toBe(400);
		const res = await call(
			"DELETE",
			`/api/support/admin/help/categories/${topic._id}`,
			{ body: { reason: "merged into FAQ" }, user: staff.admin }
		);
		expect(res.status).toBe(200);
		const log = await ServerLogModel.findOne({
			message: TOPIC_RE,
		}).lean();
		expect(log?.message).toContain('"Old topic"');
		expect(log?.message).toContain("merged into FAQ");
	});

	test("the staff Markdown preview writes no audit row", async () => {
		const before = await ServerLogModel.countDocuments({});
		const res = await call("POST", "/api/admin/preview", {
			body: { markdown: "**hi**" },
			user: staff.mod,
		});
		expect(res.status).toBe(200);
		expect(await ServerLogModel.countDocuments({})).toBe(before);
	});
});
