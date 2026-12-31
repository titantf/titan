// Staff bundles (#314): what one may hold, that it saves money, the log row,
// and that the bundle of a theme keeps its set.
import { beforeEach, describe, expect, test } from "bun:test";
import { themeSetIds } from "@hype/contracts/flair-catalog";
import type { BundleInput } from "@hype/contracts/shop-bundles";
import { ServerLogModel, ShopBundleModel, StoreItemModel } from "@hype/db";

import { ensureSiteItems, siteStoreItems } from "../inventory/site-items";
import { clearCache } from "../stats/cache";
import { listBundles } from "./bundles";
import {
	bundleSlug,
	createBundle,
	listAdminBundles,
	searchBundleItems,
	updateBundle,
} from "./bundles-admin";
import { makeItem, setupTestDb } from "./test-helpers";
import { ensureThemeBundles } from "./theme-bundles";

setupTestDb("bundles-admin");

const actor = { id: "a".repeat(24), name: "Staff" };

const input = (
	items: BundleInput["items"],
	over: Partial<BundleInput> = {}
): BundleInput => ({
	active: true,
	description: "Two for less",
	items,
	name: "Starter Pack",
	price: 800,
	...over,
});

beforeEach(async () => {
	await Promise.all([
		ServerLogModel.deleteMany({}),
		ShopBundleModel.deleteMany({}),
	]);
	clearCache();
});

describe("making one", () => {
	test("puts it in the shop with its contents, and logs it", async () => {
		const [a, b] = [await makeItem(), await makeItem({ name: "Key" })];
		const [made] = await createBundle(
			actor,
			input([
				{ itemId: a, quantity: 1 },
				{ itemId: b, quantity: 2 },
			])
		);
		expect(made).toMatchObject({
			active: true,
			fullPrice: 1500,
			name: "Starter Pack",
			price: 800,
			problem: null,
			slug: "starter-pack",
			theme: null,
		});
		const [shown] = await listBundles();
		expect(shown).toMatchObject({ price: 800, slug: "starter-pack" });
		expect(shown?.items.map(({ quantity }) => quantity)).toEqual([1, 2]);
		expect(await ServerLogModel.countDocuments({})).toBe(1);
	});

	test("refuses what cannot be a bundle, and writes nothing", async () => {
		const a = await makeItem();
		const locked = await makeItem({ price: 0 });
		await ensureSiteItems();
		const hat = String((await siteStoreItems("flair")).get("hat-party"));
		const cases: [string, BundleInput][] = [
			["NO_SAVING", input([{ itemId: a, quantity: 1 }], { price: 500 })],
			["NOT_PURCHASABLE", input([{ itemId: locked, quantity: 1 }])],
			["ONE_LOOK", input([{ itemId: hat, quantity: 2 }])],
			["ITEM_NOT_FOUND", input([{ itemId: "f".repeat(24), quantity: 1 }])],
			[
				"DUPLICATE_ITEM",
				input([
					{ itemId: a, quantity: 1 },
					{ itemId: a, quantity: 2 },
				]),
			],
			[
				"BUNDLE_TOO_BIG",
				input([
					{ itemId: a, quantity: 100 },
					{ itemId: hat, quantity: 1 },
				]),
			],
		];
		for (const [code, body] of cases) {
			// biome-ignore lint/performance/noAwaitInLoops: one refusal at a time
			await expect(createBundle(actor, body)).rejects.toMatchObject({ code });
		}
		expect(await listAdminBundles()).toEqual([]);
		expect(await ServerLogModel.countDocuments({})).toBe(0);
	});

	test("a name is taken once, and theme addresses stay free", async () => {
		const items = [{ itemId: await makeItem(), quantity: 2 }];
		await createBundle(actor, input(items));
		await expect(createBundle(actor, input(items))).rejects.toMatchObject({
			code: "BUNDLE_EXISTS",
			status: 409,
		});
		expect(bundleSlug("Theme Titan!")).toBe("set-theme-titan");
		expect(bundleSlug("Żółty  Hat")).toBe("zo-ty-hat");
		expect(bundleSlug("帽子")).toBe("set-bundle");
	});

	test("only a name in use is refused; a taken address gets a number (#5323)", async () => {
		const items = [{ itemId: await makeItem(), quantity: 2 }];
		const [first] = await createBundle(actor, input(items));
		await updateBundle(actor, first?.id ?? "", { name: "Better Pack" });
		await expect(
			createBundle(actor, input(items, { name: "better pack" }))
		).rejects.toMatchObject({ code: "BUNDLE_EXISTS" });
		await createBundle(actor, input(items));
		await createBundle(actor, input(items, { name: "帽子" }));
		await createBundle(actor, input(items, { name: "鞋子" }));
		const made = (await listAdminBundles()).map(({ name, slug }) => [
			name,
			slug,
		]);
		expect(Object.fromEntries(made)).toEqual({
			"Better Pack": "starter-pack",
			"Starter Pack": "starter-pack-2",
			帽子: "set-bundle",
			鞋子: "set-bundle-2",
		});
	});

	test("search finds only what the shop sells", async () => {
		await makeItem({ name: "Quartz Sold" });
		await makeItem({ name: "Quartz Hidden", price: 0 });
		const { items } = await searchBundleItems("quartz");
		expect(items.map(({ name }) => name)).toEqual(["Quartz Sold"]);
		expect(await searchBundleItems("qu")).toEqual({ items: [] });
	});
});

describe("changing one", () => {
	test("keeps its address, and off works when an item left the shop", async () => {
		const itemId = await makeItem();
		const items = [{ itemId, quantity: 2 }];
		const [made] = await createBundle(actor, input(items));
		const id = made?.id ?? "";
		const [renamed] = await updateBundle(
			actor,
			id,
			input(items, { name: "Better Pack", price: 700 })
		);
		expect(renamed).toMatchObject({
			name: "Better Pack",
			price: 700,
			slug: "starter-pack",
		});
		await StoreItemModel.updateOne({ _id: itemId }, { price: 0 });
		clearCache();
		expect(await listBundles()).toEqual([]);
		expect((await listAdminBundles())[0]?.problem).toContain("no longer sold");
		const [off] = await updateBundle(
			actor,
			id,
			input(items, { active: false })
		);
		expect(off?.active).toBe(false);
	});

	test("a bundle that is off takes other items, checked and logged (#4262)", async () => {
		const [old, key] = [await makeItem(), await makeItem({ name: "Key" })];
		const items = [{ itemId: old, quantity: 2 }];
		const [made] = await createBundle(actor, input(items, { active: false }));
		const id = made?.id ?? "";
		const contents = async () =>
			(await listAdminBundles())[0]?.items.map((i) => [i.id, i.quantity]);
		const logged = async () =>
			(await ServerLogModel.findOne({}).sort({ _id: -1 }).lean())?.message;

		const others = [{ itemId: key, quantity: 3 }];
		await updateBundle(actor, id, input(others, { active: false }));
		expect(await contents()).toEqual([[key, 3]]);
		expect(await logged()).toEndWith("3× Key");

		// Another item that the shop does not sell is refused, and changes nothing.
		const locked = await makeItem({ price: 0 });
		await expect(
			updateBundle(
				actor,
				id,
				input([{ itemId: locked, quantity: 1 }], { active: false })
			)
		).rejects.toMatchObject({ code: "NOT_PURCHASABLE" });
		expect(await contents()).toEqual([[key, 3]]);
	});

	test("what a save does not send stays as others set it (#5052)", async () => {
		const items = [{ itemId: await makeItem(), quantity: 2 }];
		const [made] = await createBundle(actor, input(items));
		const id = made?.id ?? "";
		// Switched off while another form was open; that form sends its new name.
		await updateBundle(actor, id, { active: false });
		const [renamed] = await updateBundle(actor, id, { name: "Better Pack" });
		expect(renamed).toMatchObject({
			active: false,
			name: "Better Pack",
			price: 800,
		});
		expect(renamed?.items.map(({ quantity }) => quantity)).toEqual([2]);
		const log = await ServerLogModel.findOne({}).sort({ _id: -1 }).lean();
		expect(log?.message).toEndWith('"Starter Pack": name "Better Pack"');

		// The price and the switch come from two forms: together they must fit.
		await updateBundle(actor, id, { price: 5000 });
		await expect(
			updateBundle(actor, id, { active: true })
		).rejects.toMatchObject({ code: "NO_SAVING" });
		expect((await listAdminBundles())[0]?.active).toBe(false);
	});

	test("a field somebody else changed is refused until it was seen (#5850)", async () => {
		const [hat, key] = [await makeItem(), await makeItem({ name: "Key" })];
		const items = [{ itemId: hat, quantity: 2 }];
		const [made] = await createBundle(actor, input(items));
		const id = made?.id ?? "";
		const seen = input(items);
		await updateBundle(actor, id, { price: 900, seen });
		// Another field than theirs: both stay.
		const [named] = await updateBundle(actor, id, { name: "Best Pack", seen });
		expect(named).toMatchObject({ name: "Best Pack", price: 900 });

		await expect(
			updateBundle(actor, id, { active: false, price: 700, seen })
		).rejects.toMatchObject({
			code: "CHANGED_MEANWHILE",
			details: { stored: { price: 900 } },
			message: expect.stringContaining("Price is now $9.00"),
			status: 409,
		});
		expect((await listAdminBundles())[0]).toMatchObject({
			active: true,
			price: 900,
		});
		const [saved] = await updateBundle(actor, id, {
			active: false,
			price: 700,
			seen: { active: true, price: 900 },
		});
		expect(saved).toMatchObject({ active: false, price: 700 });

		const others = [{ itemId: key, quantity: 3 }];
		await updateBundle(actor, id, { items: others, seen });
		await expect(
			updateBundle(actor, id, { items: [{ itemId: hat, quantity: 5 }], seen })
		).rejects.toMatchObject({
			code: "CHANGED_MEANWHILE",
			details: { stored: { items: others } },
		});
	});

	test("a theme's bundle takes a new price, never other items", async () => {
		await ensureSiteItems();
		await ensureThemeBundles();
		const bundle = (await listAdminBundles()).find(
			({ theme }) => theme === "theme-titan"
		);
		const other = await makeItem();
		const after = await updateBundle(
			actor,
			bundle?.id ?? "",
			input([{ itemId: other, quantity: 1 }], { price: 100 })
		);
		const changed = after.find(({ theme }) => theme === "theme-titan");
		expect(changed?.price).toBe(100);
		expect(changed?.items).toHaveLength(themeSetIds("theme-titan").length);
		// The job never writes it back.
		expect(await ensureThemeBundles()).toBe(0);
		expect(
			(await listAdminBundles()).find(({ theme }) => theme === "theme-titan")
				?.price
		).toBe(100);
	});
});
