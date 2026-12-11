// HTTP checks of changing a loadout (PATCH /api/tf2/creations/loadouts/:slug)
// and deleting one (DELETE …/:slug): sign-in, the owner from the session
// alone, the contract's limits, the item catalog check, the per-account rate
// limit and the exact answers.
import { describe, expect, test } from "bun:test";

import { loadoutContract } from "@hype/contracts/tf2-creations/loadout";
import type { Detail } from "./testing/kit";
import {
	ban,
	call,
	db,
	detailShape,
	exhaustLimit,
	expectError,
	makeUser,
	NO_SUCH_SLUG,
	ok,
	registerCreationsSuite,
	SOLDIER_PAYLOAD,
	STOCK_SCOUT_PAYLOAD,
	saveLoadout,
	saveToList,
} from "./testing/kit";

registerCreationsSuite();

describe("PATCH /loadouts/:slug", () => {
	test("the owner renames it, changes it and who sees it", async () => {
		const owner = await makeUser();
		const saved = await saveLoadout(owner);
		const res = await call("PATCH", `/${saved.slug}`, owner, {
			body: {
				name: "Stock Soldier",
				payload: SOLDIER_PAYLOAD,
				visibility: "unlisted",
			},
		});
		const body = await ok<Detail>(res);
		expect(body).toEqual(
			detailShape(owner, {
				createdAt: saved.createdAt,
				id: saved.id,
				name: "Stock Soldier",
				payload: SOLDIER_PAYLOAD,
				slug: saved.slug,
				visibility: "unlisted",
			})
		);
		expect(Date.parse(body.updatedAt)).toBeGreaterThanOrEqual(
			Date.parse(saved.updatedAt)
		);
		expect(loadoutContract.detail.parse(body)).toEqual(body);
		expect(await ok<Detail>(await call("GET", `/${saved.slug}`))).toEqual(body);
	});

	test("one field alone changes only that field", async () => {
		const owner = await makeUser();
		const saved = await saveLoadout(owner);
		const body = await ok<Detail>(
			await call("PATCH", `/${saved.slug}`, owner, {
				body: { name: "Renamed" },
			})
		);
		expect(body).toEqual({
			...saved,
			name: "Renamed",
			updatedAt: body.updatedAt,
		});
	});

	test("signed out is 401 and nothing changes", async () => {
		const owner = await makeUser();
		const saved = await saveLoadout(owner);
		await expectError(
			await call("PATCH", `/${saved.slug}`, null, { body: { name: "Taken" } }),
			401,
			"UNAUTHORIZED"
		);
		expect(await ok<Detail>(await call("GET", `/${saved.slug}`))).toEqual(
			saved
		);
	});

	test("someone else's: 403 when it is public or unlisted, 404 when private", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		const body = { name: "Taken" };
		const shown = await saveLoadout(owner);
		const linked = await saveLoadout(owner, { visibility: "unlisted" });
		const hidden = await saveLoadout(owner, { visibility: "private" });
		await expectError(
			await call("PATCH", `/${shown.slug}`, other, { body }),
			403,
			"FORBIDDEN"
		);
		await expectError(
			await call("PATCH", `/${linked.slug}`, other, { body }),
			403,
			"FORBIDDEN"
		);
		await expectError(
			await call("PATCH", `/${hidden.slug}`, other, { body }),
			404,
			"NOT_FOUND"
		);
		await expectError(
			await call("PATCH", `/${NO_SUCH_SLUG}`, other, { body }),
			404,
			"NOT_FOUND"
		);
		const names = await db.Tf2CreationModel.find({ userId: owner.id })
			.select({ name: 1 })
			.lean();
		expect(names.map((row) => row.name)).toEqual([
			"Stock Scout",
			"Stock Scout",
			"Stock Scout",
		]);
	});

	test("an owner in the body is refused; the owner never changes", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		const saved = await saveLoadout(owner);
		for (const body of [
			{ name: "Mine now", userId: other.id },
			{ name: "Mine now", owner: { id: other.id } },
			{ slug: "BBBBBBBBBB" },
			{ saveCount: 99 },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await call("PATCH", `/${saved.slug}`, owner, { body });
			await expectError(res, 400, "VALIDATION_ERROR");
		}
		const stored = await db.Tf2CreationModel.findOne({
			slug: saved.slug,
		}).lean();
		expect([
			stored?.userId.toString(),
			stored?.name,
			stored?.saveCount,
		]).toEqual([owner.id, "Stock Scout", 0]);
	});

	test("the contract's limits: nothing to change, name, items, HTML, slug", async () => {
		const owner = await makeUser();
		const saved = await saveLoadout(owner);
		const refused = [
			{},
			{ name: "x".repeat(81) },
			{ name: "" },
			{ name: "<img src=x onerror=alert(1)>" },
			{ visibility: "everyone" },
			{
				payload: {
					...STOCK_SCOUT_PAYLOAD,
					items: Array.from({ length: 10 }, (_, index) => ({
						defindex: index,
						slot: "cosmetic",
					})),
				},
			},
			{ payload: { ...STOCK_SCOUT_PAYLOAD, schemaVersion: 2 } },
		];
		for (const body of refused) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await call("PATCH", `/${saved.slug}`, owner, { body });
			await expectError(res, 400, "VALIDATION_ERROR");
		}
		await expectError(
			await call("PATCH", "/not-a-slug", owner, { body: { name: "Renamed" } }),
			400,
			"VALIDATION_ERROR"
		);
		await expectError(
			await call("PATCH", `/${saved.slug}`, owner, {
				body: { name: "Renamed", padding: "x".repeat(17 * 1024) },
			}),
			413,
			"PAYLOAD_TOO_LARGE"
		);
		expect(await ok<Detail>(await call("GET", `/${saved.slug}`))).toEqual(
			saved
		);
	});

	test("a changed loadout is checked against the item catalog", async () => {
		const owner = await makeUser();
		const saved = await saveLoadout(owner);
		const res = await call("PATCH", `/${saved.slug}`, owner, {
			body: {
				payload: {
					...STOCK_SCOUT_PAYLOAD,
					items: [{ defindex: 18, slot: "primary" }],
				},
			},
		});
		const error = await expectError(res, 400, "LOADOUT_ITEMS_INVALID");
		expect(error.details?.issues).toEqual([
			{
				message: "Item 18 is not in the scout catalog",
				path: "payload.items.0.defindex",
			},
		]);
	});

	test("a blocked name is 400; a banned account cannot change anything", async () => {
		const owner = await makeUser();
		const saved = await saveLoadout(owner);
		await expectError(
			await call("PATCH", `/${saved.slug}`, owner, { body: { name: "kys" } }),
			400,
			"NAME_NOT_ALLOWED"
		);
		await ban(owner);
		await expectError(
			await call("PATCH", `/${saved.slug}`, owner, { body: { name: "Fine" } }),
			403,
			"FORBIDDEN"
		);
	});

	test("going private takes it off every saved list", async () => {
		const owner = await makeUser();
		const reader = await makeUser();
		const saved = await saveLoadout(owner);
		await saveToList(reader, saved.slug);
		const body = await ok<Detail>(
			await call("PATCH", `/${saved.slug}`, owner, {
				body: { visibility: "private" },
			})
		);
		expect([body.visibility, body.saveCount]).toEqual(["private", 0]);
		expect(
			await db.Tf2CreationSaveModel.countDocuments({ creationId: saved.id })
		).toBe(0);
		await expectError(
			await call("GET", `/${saved.slug}`, reader),
			404,
			"NOT_FOUND"
		);
	});

	test("per account rate limit: 429, another account is not held", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		const mine = await saveLoadout(owner);
		const theirs = await saveLoadout(other);
		await exhaustLimit("write", owner);
		const res = await call("PATCH", `/${mine.slug}`, owner, {
			body: { name: "Renamed" },
		});
		await expectError(res, 429, "RATE_LIMITED");
		expect(res.headers.get("retry-after")).not.toBeNull();
		await ok(
			await call("PATCH", `/${theirs.slug}`, other, {
				body: { name: "Renamed" },
			})
		);
	});
});

describe("DELETE /loadouts/:slug", () => {
	test("the owner deletes it, and every save of it goes too", async () => {
		const owner = await makeUser();
		const reader = await makeUser();
		const saved = await saveLoadout(owner);
		await saveToList(reader, saved.slug);
		const res = await call("DELETE", `/${saved.slug}`, owner);
		expect([res.status, await res.text()]).toEqual([204, ""]);
		expect(await db.Tf2CreationModel.countDocuments({ slug: saved.slug })).toBe(
			0
		);
		expect(
			await db.Tf2CreationSaveModel.countDocuments({ creationId: saved.id })
		).toBe(0);
		await expectError(
			await call("GET", `/${saved.slug}`, owner),
			404,
			"NOT_FOUND"
		);
		await expectError(
			await call("DELETE", `/${saved.slug}`, owner),
			404,
			"NOT_FOUND"
		);
	});

	test("signed out is 401 and it stays", async () => {
		const owner = await makeUser();
		const saved = await saveLoadout(owner);
		await expectError(
			await call("DELETE", `/${saved.slug}`),
			401,
			"UNAUTHORIZED"
		);
		expect(await db.Tf2CreationModel.countDocuments({ slug: saved.slug })).toBe(
			1
		);
	});

	test("someone else's: 403 when it can be read, 404 when private; it stays", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		const shown = await saveLoadout(owner);
		const hidden = await saveLoadout(owner, { visibility: "private" });
		await expectError(
			await call("DELETE", `/${shown.slug}`, other),
			403,
			"FORBIDDEN"
		);
		await expectError(
			await call("DELETE", `/${hidden.slug}`, other),
			404,
			"NOT_FOUND"
		);
		await expectError(
			await call("DELETE", "/not-a-slug", other),
			400,
			"VALIDATION_ERROR"
		);
		expect(await db.Tf2CreationModel.countDocuments({ userId: owner.id })).toBe(
			2
		);
	});

	test("per account rate limit: 429 and it stays", async () => {
		const owner = await makeUser();
		const saved = await saveLoadout(owner);
		await exhaustLimit("write", owner);
		await expectError(
			await call("DELETE", `/${saved.slug}`, owner),
			429,
			"RATE_LIMITED"
		);
		expect(await db.Tf2CreationModel.countDocuments({ slug: saved.slug })).toBe(
			1
		);
	});
});
