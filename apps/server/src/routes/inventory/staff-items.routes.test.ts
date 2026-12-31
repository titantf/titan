// HTTP-level checks of the staff Items manager: the role matrix on every
// route, a crafted admin request with owner-only fields, create and edit
// read back, the history and staff log rows (before, after, reason, copies),
// `searchName`, and what the game and the caches see after a save.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import { STAFF_ITEM_FIELDS } from "@hype/contracts/staff-item-registry";
import type { StaffItemsMeta } from "@hype/contracts/staff-items";

import { catalogPage } from "../../services/game/store/catalog";
import { storeCatalog } from "../../services/inventory/catalog-cache";
import {
	type Cast,
	call,
	changesFor,
	createItem,
	db,
	detailOf,
	eachInTurn,
	errorCode,
	errorOf,
	giveCopies,
	ITEMS,
	patchItem,
	savedOf,
	seedItem,
	setUpCast,
	staffLogFor,
	type TestUser,
	tearDown,
} from "../../testing/staff-items-harness";

let cast: Cast;
const NEW_ITEM = {
	name: "Staff Made Trail",
	price: 1200,
	quality: "Rare",
	reason: "new seasonal trail",
	type: "Trail",
};

beforeAll(async () => {
	cast = await setUpCast();
}, 120_000);

afterAll(tearDown);

describe("role matrix", () => {
	const statusFor = async (
		method: string,
		path: string,
		body: unknown,
		user?: TestUser
	) => (await call(method, path, { body, user })).status;

	test("reads: signed out 401, player and mod 403, admin and root 200", async () => {
		const id = await seedItem();
		await eachInTurn(
			[ITEMS, `${ITEMS}/meta`, `${ITEMS}/${id}`],
			async (path) => {
				expect(await statusFor("GET", path, undefined)).toBe(401);
				expect(await statusFor("GET", path, undefined, cast.member)).toBe(403);
				expect(await statusFor("GET", path, undefined, cast.mod)).toBe(403);
				expect(await statusFor("GET", path, undefined, cast.admin)).toBe(200);
				expect(await statusFor("GET", path, undefined, cast.root)).toBe(200);
			}
		);
	});

	test("root-only routes refuse players, moderators and admins", async () => {
		const id = await seedItem();
		const change = String(new db.mongoose.Types.ObjectId());
		const reason = { reason: "role matrix" };
		const routes: [string, string, unknown][] = [
			["GET", `${ITEMS}/submissions`, undefined],
			["POST", ITEMS, NEW_ITEM],
			["POST", `${ITEMS}/bulk`, { action: "feature", ids: [id], ...reason }],
			["POST", `${ITEMS}/from-submission/${change}`, undefined],
			["POST", `${ITEMS}/${id}/retire`, reason],
			["POST", `${ITEMS}/${id}/restore`, reason],
			["POST", `${ITEMS}/${id}/duplicate`, undefined],
			["POST", `${ITEMS}/${id}/changes/${change}/revert`, reason],
		];
		await eachInTurn(routes, async ([method, path, body]) => {
			expect([path, await statusFor(method, path, body)]).toEqual([path, 401]);
			await eachInTurn([cast.member, cast.mod, cast.admin], async (user) => {
				expect([path, await statusFor(method, path, body, user)]).toEqual([
					path,
					403,
				]);
			});
		});
		// Nothing was created, retired or copied by the refused requests.
		expect(
			await db.StoreItemModel.countDocuments({ name: NEW_ITEM.name })
		).toBe(0);
		expect((await detailOf(id, cast.root)).item.retiredAt).toBeNull();
		expect(await changesFor(id)).toHaveLength(0);
	});

	test("PATCH: player and mod 403, admin and root may edit the name", async () => {
		const id = await seedItem();
		const body = { name: "Renamed By Staff" };
		expect((await patchItem(id, cast.member, body)).status).toBe(403);
		expect((await patchItem(id, cast.mod, body)).status).toBe(403);
		expect((await patchItem(id, cast.admin, body)).status).toBe(200);
		expect(
			(await patchItem(id, cast.root, { name: "Renamed Again" })).status
		).toBe(200);
	});

	test("every field as an admin: presentation fields pass, the rest is refused and nothing is written", async () => {
		const samples: Record<string, unknown> = {
			currency: "gems",
			currencyPrice: 500,
			description: "A new description",
			failChance: 25,
			featured: true,
			function: "Item_Refund",
			image: "images/items/new.png",
			isGiftable: true,
			isMarketable: true,
			isTradable: true,
			loadoutSlot: 6,
			// Not the seeded 5: an unchanged value is no change to refuse.
			maxLevel: 7,
			minLevel: 1,
			name: "Admin Renamed",
			plusOnly: true,
			price: 1,
			quality: "Legendary",
			sale: 0.9,
			saleEndsAt: 1_893_456_000_000,
			saleStartsAt: 1_892_160_000_000,
			shopLimit: 25,
			type: "Battle Call",
			typeCustom: "Relic",
		};
		await eachInTurn(STAFF_ITEM_FIELDS, async (field) => {
			const id = await seedItem({ maxLevel: 5 });
			const before = (await detailOf(id, cast.admin)).item.values;
			const res = await patchItem(id, cast.admin, {
				[field.key]: samples[field.key],
				confirmFree: true,
				confirmOwned: true,
				reason: "crafted by an admin",
			});
			const after = (await detailOf(id, cast.admin)).item.values;
			if (field.minRole === "admin") {
				expect([field.key, res.status]).toEqual([field.key, 200]);
				expect(after[field.key]).toEqual(samples[field.key] as never);
			} else {
				expect([field.key, res.status]).toEqual([field.key, 403]);
				expect(await errorCode(res)).toBe("ITEM_FIELD_FORBIDDEN");
				expect(after).toEqual(before);
				expect(await changesFor(id)).toHaveLength(0);
			}
		});
	});

	test("a crafted admin request mixing a name with a price is refused whole", async () => {
		const id = await seedItem({ price: 5000 });
		const res = await patchItem(id, cast.admin, {
			name: "Looks Harmless",
			price: 1,
			reason: "crafted",
		});
		expect(res.status).toBe(403);
		expect((await errorOf(res)).details).toEqual({ fields: ["price"] });
		const { values } = (await detailOf(id, cast.admin)).item;
		expect(values.price).toBe(5000);
		expect(values.name).not.toBe("Looks Harmless");
	});

	test("fields outside the registry are refused for everyone", async () => {
		const id = await seedItem();
		const bodies = [
			{ sold: 999 },
			{ retiredAt: null },
			{ searchName: "X" },
			{ legacyId: 1 },
			{ allowUnknownFunction: true, function: "Item_Mine", reason: "try" },
		];
		await eachInTurn(bodies, async (body) => {
			expect((await patchItem(id, cast.root, body)).status).toBe(400);
		});
		expect(await changesFor(id)).toHaveLength(0);
	});

	test("mutations need an Idempotency-Key", async () => {
		const res = await call("POST", ITEMS, {
			body: NEW_ITEM,
			key: false,
			user: cast.root,
		});
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBe("IDEMPOTENCY_KEY_REQUIRED");
	});
});

describe("create and edit", () => {
	test("root creates an item; it reads back, with searchName and a history row", async () => {
		const res = await createItem(cast.root, {
			...NEW_ITEM,
			functionSpec: { kind: "trail", name: "materials/sprites/trails/x.vmt" },
			loadoutSlot: 16,
			name: "Created #FF0000Trail",
		});
		expect(res.status).toBe(201);
		const { item } = await savedOf(res);
		expect(item.values).toMatchObject({
			function: "materials/sprites/trails/x.vmt",
			loadoutSlot: 16,
			price: 1200,
			quality: "Rare",
			type: "Trail",
		});
		expect(item.kind).toBe("trail");
		expect(item.state).toBe("shop");
		expect(item.legacyId).toBeNull();
		// "QUALITY NAME" without the colour code, upper case.
		expect(item.searchName).toBe("RARE CREATED TRAIL");
		const [row] = await changesFor(item.id);
		expect(row).toMatchObject({
			action: "create",
			ownedCopies: 0,
			reason: "new seasonal trail",
		});
		expect(String(row?.actorId)).toBe(cast.root.id);
		expect(row?.changes.map((c) => c.field)).toContain("price");
		const [line] = await staffLogFor(item.id);
		expect(line).toContain("created item");
		expect(line).toContain("reason: new seasonal trail");
	});

	test("the same create sent twice with one key makes one item", async () => {
		const key = randomUUID();
		const body = { ...NEW_ITEM, name: "Only Once" };
		const first = await createItem(cast.root, body, key);
		const second = await createItem(cast.root, body, key);
		expect(first.status).toBe(201);
		expect(second.status).toBe(201);
		expect((await savedOf(second)).item.id).toBe(
			(await savedOf(first)).item.id
		);
		expect(await db.StoreItemModel.countDocuments({ name: "Only Once" })).toBe(
			1
		);
	});

	test("an edit writes before and after, the reason and the copies held, and keeps searchName", async () => {
		const id = await seedItem({
			name: "Old Name",
			price: 1000,
			quality: "Epic",
		});
		await giveCopies(cast.member, id, 3);
		await giveCopies(cast.mod, id, 1);
		const res = await patchItem(id, cast.root, {
			name: "New Name",
			price: 750,
			reason: "price review",
			sale: 0.2,
		});
		expect(res.status).toBe(200);
		const saved = await savedOf(res);
		expect(saved.changes).toEqual([
			{ after: "New Name", before: "Old Name", field: "name" },
			{ after: 750, before: 1000, field: "price" },
			{ after: 0.2, before: 0, field: "sale" },
		]);
		expect(saved.item.searchName).toBe("EPIC NEW NAME");
		const stored = await db.StoreItemModel.findById(id).lean();
		expect(stored).toMatchObject({
			name: "New Name",
			price: 750,
			sale: 0.2,
			searchName: "EPIC NEW NAME",
		});
		const [row] = await changesFor(id);
		expect(row).toMatchObject({
			action: "edit",
			ownedCopies: 4,
			ownedPlayers: 2,
			reason: "price review",
		});
		expect(row?.changes).toEqual(saved.changes);
		const [line] = await staffLogFor(id);
		expect(line).toContain("price 10.00 -> 7.50");
		expect(line).toContain("sale 0% -> 20%");
		expect(line).toContain("[4 copies held by 2 players]");
		expect(line).toContain("reason: price review");
		// The history the editor shows.
		const { history } = await detailOf(id, cast.admin);
		expect(history[0]).toMatchObject({
			action: "edit",
			actor: { id: cast.root.id },
			ownedCopies: 4,
			reason: "price review",
		});
		expect(history[0]?.changes[1]).toMatchObject({ label: "Price" });
	});

	test("a field somebody else changed since the page was opened is not overwritten", async () => {
		const id = await seedItem({ name: "Two Editors", price: 500 });
		const reason = "price review";
		// Both pages show 5.00. The first save goes through.
		const seen = { price: 500 };
		const first = { price: 700, reason, seen };
		expect((await patchItem(id, cast.root, first)).status).toBe(200);
		const late = await patchItem(id, cast.root, { price: 600, reason, seen });
		expect(late.status).toBe(409);
		expect(await errorOf(late)).toMatchObject({
			code: "ITEM_CHANGED",
			details: { stored: { price: 700 } },
		});
		expect((await detailOf(id, cast.root)).item.values.price).toBe(700);
		expect(await changesFor(id)).toHaveLength(1);
		// Another field is no conflict, and neither is a second, informed save.
		const other = { description: "Shiny", seen: { description: "" } };
		expect((await patchItem(id, cast.root, other)).status).toBe(200);
		const informed = { price: 600, reason, seen: { price: 700 } };
		expect((await patchItem(id, cast.root, informed)).status).toBe(200);
	});

	test("a new limit counts its copies from 0, a changed one goes on", async () => {
		const id = await seedItem({
			limitSold: 25,
			name: "Limit Again",
			shopLimit: 25,
		});
		const limitSold = async () =>
			(await db.StoreItemModel.findById(id).lean())?.limitSold;
		const setLimit = async (shopLimit: number) => {
			expect((await patchItem(id, cast.root, { shopLimit })).status).toBe(200);
			return await limitSold();
		};
		expect(await setLimit(30)).toBe(25);
		expect(await setLimit(0)).toBe(25);
		// Undo of "limit off" is the old limit, with what it sold.
		const [off] = await changesFor(id);
		const undo = await call(
			"POST",
			`${ITEMS}/${id}/changes/${String(off?._id)}/revert`,
			{ body: { reason: "keep the limit" }, user: cast.root }
		);
		expect(undo.status).toBe(200);
		expect(await limitSold()).toBe(25);
		expect(await setLimit(0)).toBe(25);
		const startedAt = async () =>
			(await db.StoreItemModel.findById(id).lean())?.limitStartedAt;
		expect(await startedAt()).toBeUndefined();
		expect(await setLimit(20)).toBe(0);
		expect(await startedAt()).toBeInstanceOf(Date);
	});

	test("the history cannot be rewritten", async () => {
		const id = await seedItem();
		await patchItem(id, cast.root, { name: "Logged Rename" });
		const filter = { itemId: id };
		// exec(): `rejects` takes a promise, not a mongoose query (a thenable).
		await expect(
			db.StoreItemChangeModel.updateMany(filter, {
				$set: { reason: "x" },
			}).exec()
		).rejects.toThrow("append only");
		await expect(
			db.StoreItemChangeModel.deleteMany(filter).exec()
		).rejects.toThrow("append only");
		expect(await changesFor(id)).toHaveLength(1);
	});

	test("validation: unknown function, slot, free price, owned copies, reason", async () => {
		const id = await seedItem({ price: 1000 });
		await giveCopies(cast.member, id, 2);
		const reason = { reason: "validation test" };
		const expectCode = async (body: unknown, status: number, code: string) => {
			const res = await patchItem(id, cast.root, body);
			expect([code, res.status]).toEqual([code, status]);
			expect(await errorCode(res)).toBe(code);
		};
		await expectCode(
			{ function: "Item_MadeUp", confirmOwned: true, ...reason },
			400,
			"ITEM_FUNCTION_UNKNOWN"
		);
		await expectCode(
			{ functionSpec: { kind: "warpDrive", name: "x" }, ...reason },
			400,
			"ITEM_KIND_UNKNOWN"
		);
		await expectCode(
			{
				confirmOwned: true,
				functionSpec: { color: "FF0000", kind: "nameTag" },
				...reason,
			},
			400,
			"ITEM_KIND_MISMATCH"
		);
		await expectCode({ loadoutSlot: 6 }, 400, "ITEM_SLOT_TYPE_MISMATCH");
		await expectCode({ price: 900 }, 400, "REASON_REQUIRED");
		await expectCode({ price: 0, ...reason }, 409, "ITEM_CONFIRM_FREE");
		await expectCode({ sale: 1, ...reason }, 409, "ITEM_CONFIRM_FREE");
		const owned = await patchItem(id, cast.root, {
			isTradable: true,
			...reason,
		});
		expect(owned.status).toBe(409);
		expect(await errorOf(owned)).toMatchObject({
			code: "ITEM_CONFIRM_OWNED",
			details: { fields: ["isTradable"], ownedCopies: 2, ownedPlayers: 1 },
		});
		// Nothing above was saved.
		expect(await changesFor(id)).toHaveLength(0);
		// With the confirmations and the reason, each one goes through.
		const ok = await patchItem(id, cast.root, {
			confirmFree: true,
			confirmOwned: true,
			functionSpec: { kind: "other", name: "Item_Refund" },
			isTradable: true,
			price: 0,
			...reason,
		});
		expect(ok.status).toBe(200);
		expect((await savedOf(ok)).item.values).toMatchObject({
			function: "Item_Refund",
			isTradable: true,
			price: 0,
		});
	});

	test("after a save the game catalog, its revision and the item cache show the new price", async () => {
		const id = await seedItem({ name: "Cache Probe", price: 400 });
		await db.StoreItemModel.collection.updateOne(
			{ _id: new db.mongoose.Types.ObjectId(id) },
			{ $set: { updatedAt: new Date(Date.now() - 60_000) } }
		);
		// Warm both copies, then edit.
		expect((await storeCatalog([id])).get(id)?.price).toBe(400);
		const before = await catalogPage({ limit: 60, page: 0 });
		const res = await patchItem(id, cast.root, {
			price: 450,
			reason: "cache test",
		});
		expect(res.status).toBe(200);
		expect((await storeCatalog()).get(id)?.price).toBe(450);
		const delta = await catalogPage({ limit: 60, page: 0, since: before.rev });
		expect(delta.rev).toBeGreaterThanOrEqual(before.rev);
		expect(delta.items.find((item) => item.id === id)).toMatchObject({
			p: 450,
		});
	});

	test("meta lists the types, slots and known functions", async () => {
		const res = await call("GET", `${ITEMS}/meta`, { user: cast.admin });
		const meta = (await res.json()) as StaffItemsMeta;
		expect(meta.types).toContain("Battle Call");
		expect(meta.consumables).toContain("Item_Nuke");
		expect(meta.chests[0]).toBe("Chest");
		expect(meta.specials.map((s) => s.value)).toContain("Item_GiftPlus");
		expect(meta.slots.find((s) => s.slot === 6)?.category).toBe("Battle Call");
	});
});
