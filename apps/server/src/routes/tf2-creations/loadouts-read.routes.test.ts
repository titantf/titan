// HTTP checks of reading loadouts: the public list (GET
// /api/tf2/creations/loadouts), my own (GET …/mine), my saved list (GET
// …/saved) and one by its slug (GET …/:slug). Who sees what, the paging and
// filter limits, the per-visitor rate limit and the exact answers.
import { beforeEach, describe, expect, test } from "bun:test";

import { loadoutContract } from "@hype/contracts/tf2-creations/loadout";
import type { Detail, Page } from "./testing/kit";
import {
	call,
	clearCreations,
	detailShape,
	exhaustLimit,
	expectError,
	makeUser,
	NO_SUCH_SLUG,
	ok,
	registerCreationsSuite,
	SOLDIER_PAYLOAD,
	saveLoadout,
	saveToList,
	summaryOf,
} from "./testing/kit";

registerCreationsSuite();

beforeEach(clearCreations);

describe("GET /loadouts", () => {
	test("anyone reads the public ones, newest first, as list rows", async () => {
		const author = await makeUser();
		const first = await saveLoadout(author);
		await saveLoadout(author, { visibility: "unlisted" });
		await saveLoadout(author, { visibility: "private" });
		const last = await saveLoadout(author, {
			name: "Stock Soldier",
			payload: SOLDIER_PAYLOAD,
		});
		const res = await call("GET", "");
		const body = await ok<Page>(res);
		expect(body).toEqual({
			items: [summaryOf(last), summaryOf(first)],
			nextCursor: null,
		});
		expect(body.items[0]).not.toHaveProperty("savedByMe");
		expect(loadoutContract.page.parse(body)).toEqual(body);
		expect(res.headers.get("content-type")).toStartWith("application/json");
	});

	test("the class filter and the most saved order", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const scout = await saveLoadout(author);
		const soldier = await saveLoadout(author, { payload: SOLDIER_PAYLOAD });
		await saveToList(reader, scout.slug);
		const soldiers = await ok<Page>(await call("GET", "?class=soldier"));
		expect(soldiers.items.map((row) => row.slug)).toEqual([soldier.slug]);
		const bySaves = await ok<Page>(await call("GET", "?sort=saves"));
		expect(bySaves.items).toEqual([
			summaryOf(scout, { saveCount: 1 }),
			summaryOf(soldier),
		]);
	});

	test("pages by cursor; a cursor of another order is refused", async () => {
		const author = await makeUser();
		const older = await saveLoadout(author);
		const newer = await saveLoadout(author);
		const pageOne = await ok<Page>(await call("GET", "?limit=1"));
		expect(pageOne.items.map((row) => row.slug)).toEqual([newer.slug]);
		expect(pageOne.nextCursor).toEqual(expect.any(String));
		const cursor = encodeURIComponent(pageOne.nextCursor ?? "");
		const pageTwo = await ok<Page>(
			await call("GET", `?limit=1&cursor=${cursor}`)
		);
		expect(pageTwo).toEqual({ items: [summaryOf(older)], nextCursor: null });
		await expectError(
			await call("GET", `?sort=saves&cursor=${cursor}`),
			400,
			"INVALID_CURSOR"
		);
		await expectError(
			await call("GET", "?cursor=not-a-cursor"),
			400,
			"INVALID_CURSOR"
		);
	});

	test("limits of the query: page size, class, sort, unknown keys", async () => {
		for (const query of [
			"?limit=49",
			"?limit=0",
			"?limit=many",
			"?class=wizard",
			"?sort=old",
			"?page=2",
			"?userId=0123456789abcdef01234567",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			await expectError(await call("GET", query), 400, "VALIDATION_ERROR");
		}
		const widest = await ok<Page>(await call("GET", "?limit=48"));
		expect(widest.items).toEqual([]);
	});

	test("rate limit per visitor: 429, another visitor is not held", async () => {
		const reader = await makeUser();
		await exhaustLimit("read", reader);
		const res = await call("GET", "", reader);
		await expectError(res, 429, "RATE_LIMITED");
		expect(res.headers.get("retry-after")).not.toBeNull();
		await ok(await call("GET", "", await makeUser()));
	});
});

describe("GET /loadouts/mine", () => {
	test("signed out is 401", async () => {
		await expectError(await call("GET", "/mine"), 401, "UNAUTHORIZED");
	});

	test("my own of every visibility, last edited first, nobody else's", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		const shown = await saveLoadout(owner);
		const hidden = await saveLoadout(owner, { visibility: "private" });
		const linked = await saveLoadout(owner, { visibility: "unlisted" });
		await saveLoadout(other);
		const renamed = await ok<Detail>(
			await call("PATCH", `/${shown.slug}`, owner, {
				body: { name: "Edited last" },
			})
		);
		const body = await ok<Page>(await call("GET", "/mine", owner));
		expect(body).toEqual({
			items: [summaryOf(renamed), summaryOf(linked), summaryOf(hidden)],
			nextCursor: null,
		});
		expect(loadoutContract.page.parse(body)).toEqual(body);
	});

	test("pages by cursor; a page over the limit is 400", async () => {
		const owner = await makeUser();
		const older = await saveLoadout(owner);
		const newer = await saveLoadout(owner);
		const pageOne = await ok<Page>(await call("GET", "/mine?limit=1", owner));
		expect(pageOne.items.map((row) => row.slug)).toEqual([newer.slug]);
		const cursor = encodeURIComponent(pageOne.nextCursor ?? "");
		const pageTwo = await ok<Page>(
			await call("GET", `/mine?limit=1&cursor=${cursor}`, owner)
		);
		expect(pageTwo.items.map((row) => row.slug)).toEqual([older.slug]);
		expect(pageTwo.nextCursor).toBeNull();
		for (const query of ["?limit=49", "?class=scout"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			await expectError(
				await call("GET", `/mine${query}`, owner),
				400,
				"VALIDATION_ERROR"
			);
		}
	});

	test("rate limit per account: 429", async () => {
		const owner = await makeUser();
		await exhaustLimit("read", owner);
		await expectError(await call("GET", "/mine", owner), 429, "RATE_LIMITED");
	});
});

describe("GET /loadouts/saved", () => {
	test("signed out is 401", async () => {
		await expectError(await call("GET", "/saved"), 401, "UNAUTHORIZED");
	});

	test("other people's I saved, last saved first, with their save count", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const other = await makeUser();
		const first = await saveLoadout(author);
		const second = await saveLoadout(author, { visibility: "unlisted" });
		const notMine = await saveLoadout(author);
		await saveToList(reader, first.slug);
		await saveToList(reader, second.slug);
		await saveToList(other, notMine.slug);
		const body = await ok<Page>(await call("GET", "/saved", reader));
		expect(body).toEqual({
			items: [
				summaryOf(second, { saveCount: 1 }),
				summaryOf(first, { saveCount: 1 }),
			],
			nextCursor: null,
		});
		expect(loadoutContract.page.parse(body)).toEqual(body);
		const pageOne = await ok<Page>(await call("GET", "/saved?limit=1", reader));
		expect(pageOne.items.map((row) => row.slug)).toEqual([second.slug]);
		expect(pageOne.nextCursor).toEqual(expect.any(String));
	});

	test("one its owner made private or deleted leaves the list", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const hiddenLater = await saveLoadout(author);
		const deletedLater = await saveLoadout(author);
		await saveToList(reader, hiddenLater.slug);
		await saveToList(reader, deletedLater.slug);
		await ok(
			await call("PATCH", `/${hiddenLater.slug}`, author, {
				body: { visibility: "private" },
			})
		);
		const gone = await call("DELETE", `/${deletedLater.slug}`, author);
		expect(gone.status).toBe(204);
		const body = await ok<Page>(await call("GET", "/saved", reader));
		expect(body).toEqual({ items: [], nextCursor: null });
	});

	test("limits of the query and the rate limit per account", async () => {
		const reader = await makeUser();
		await expectError(
			await call("GET", "/saved?limit=49", reader),
			400,
			"VALIDATION_ERROR"
		);
		await exhaustLimit("read", reader);
		await expectError(await call("GET", "/saved", reader), 429, "RATE_LIMITED");
	});
});

describe("GET /loadouts/:slug", () => {
	test("anyone reads a public one in full", async () => {
		const author = await makeUser();
		const saved = await saveLoadout(author);
		const res = await call("GET", `/${saved.slug}`);
		const body = await ok<Detail>(res);
		expect(body).toEqual(detailShape(author));
		expect(body).toEqual(saved);
		expect(loadoutContract.detail.parse(body)).toEqual(body);
	});

	test("a reader who saved it sees savedByMe and the count", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const saved = await saveLoadout(author);
		await saveToList(reader, saved.slug);
		expect(
			await ok<Detail>(await call("GET", `/${saved.slug}`, reader))
		).toEqual({ ...saved, saveCount: 1, savedByMe: true });
		expect(
			await ok<Detail>(await call("GET", `/${saved.slug}`, author))
		).toEqual({ ...saved, saveCount: 1, savedByMe: false });
	});

	test("an unlisted one is read by its slug and never listed", async () => {
		const author = await makeUser();
		const saved = await saveLoadout(author, { visibility: "unlisted" });
		const body = await ok<Detail>(await call("GET", `/${saved.slug}`));
		expect(body).toEqual(saved);
		expect((await ok<Page>(await call("GET", ""))).items).toEqual([]);
	});

	test("a private one is its owner's alone: 404 for everyone else", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const saved = await saveLoadout(author, { visibility: "private" });
		expect(
			await ok<Detail>(await call("GET", `/${saved.slug}`, author))
		).toEqual(saved);
		const forReader = await expectError(
			await call("GET", `/${saved.slug}`, reader),
			404,
			"NOT_FOUND"
		);
		await expectError(await call("GET", `/${saved.slug}`), 404, "NOT_FOUND");
		const missing = await expectError(
			await call("GET", `/${NO_SUCH_SLUG}`, reader),
			404,
			"NOT_FOUND"
		);
		// The same answer as a slug that does not exist: nothing leaks.
		expect(forReader).toEqual(missing);
	});

	test("a slug of the wrong shape is 400", async () => {
		for (const slug of [
			"short",
			"has-dashes1",
			"..%2F..%2Fetc",
			"A".repeat(11),
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			await expectError(await call("GET", `/${slug}`), 400, "VALIDATION_ERROR");
		}
	});

	test("any query key is 400", async () => {
		const author = await makeUser();
		const saved = await saveLoadout(author);
		await expectError(
			await call("GET", `/${saved.slug}?owner=${author.id}`, author),
			400,
			"VALIDATION_ERROR"
		);
	});

	test("rate limit per visitor: 429", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const saved = await saveLoadout(author);
		await exhaustLimit("read", reader);
		await expectError(
			await call("GET", `/${saved.slug}`, reader),
			429,
			"RATE_LIMITED"
		);
		await ok(await call("GET", `/${saved.slug}`, author));
	});
});
