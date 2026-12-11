// HTTP tests of the items of a workshop collection: add (once each, owner
// only, never a closed or deleted submission), remove, reorder (the whole
// order: the same ids, no duplicates), the item limit, deleted and closed
// submissions dropping out of the public view, "In N collections", the
// "Add to collection" list and the collection's score.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { WorkshopDetail } from "@hype/contracts/workshop";
import type {
	CollectionDetail,
	CollectionItemsResult,
	CollectionList,
	MyCollections,
} from "@hype/contracts/workshop-social";
import { WORKSHOP_COLLECTION_ITEMS_MAX } from "@hype/contracts/workshop-social";

import { recountWorkshopSocial } from "../services/workshop/social-recount";
import { clearTestDatabase } from "../testing/db";
import type { TestUser } from "../testing/workshop-social";
import {
	call,
	db,
	makeUser,
	oid,
	seedSubmission,
} from "../testing/workshop-social";

const { mongoose, WorkshopCollectionModel, WorkshopSubmissionModel } = db;

let owner: TestUser;
let other: TestUser;
let mod: TestUser;
let author: TestUser;

const create = async (user: TestUser, body: Record<string, unknown> = {}) =>
	(
		await call<{ id: string }>("POST", "/collections", user, {
			title: "Shelf",
			...body,
		})
	).body.id;
const add = (user: TestUser | null, id: string, submission: string) =>
	call<CollectionItemsResult>(
		"PUT",
		`/collections/${id}/items/${submission}`,
		user
	);
const remove = (user: TestUser | null, id: string, submission: string) =>
	call<CollectionItemsResult>(
		"DELETE",
		`/collections/${id}/items/${submission}`,
		user
	);
const reorder = (user: TestUser | null, id: string, order: string[]) =>
	call<CollectionItemsResult>("PUT", `/collections/${id}/order`, user, {
		order,
	});
const detail = async (user: TestUser | null, id: string) =>
	(await call<CollectionDetail>("GET", `/collections/${id}`, user)).body;
const idsOf = (view: CollectionDetail) =>
	view.items.map((item) => item.submissionId);

/** A collection of `owner` holding `count` fresh submissions, in order. */
async function shelf(count: number) {
	const id = await create(owner);
	const subs: string[] = [];
	for (let i = 0; i < count; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: the order of adding is the point
		const sub = await seedSubmission(author, { title: `Item ${i}` });
		await add(owner, id, sub);
		subs.push(sub);
	}
	return { id, subs };
}

beforeAll(async () => {
	owner = await makeUser();
	other = await makeUser();
	mod = await makeUser("mod");
	author = await makeUser();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("items", () => {
	test("the owner adds each submission once, in order, and removes them", async () => {
		const id = await create(owner);
		const first = await seedSubmission(author);
		const second = await seedSubmission(author);

		expect((await add(owner, id, first)).body).toEqual({ itemCount: 1 });
		// A double click adds it once; adding it again later changes nothing.
		const twice = await Promise.all([
			add(owner, id, second),
			add(owner, id, second),
		]);
		expect(twice.map((r) => r.status)).toEqual([200, 200]);
		expect((await add(owner, id, first)).body).toEqual({ itemCount: 2 });
		const view = await detail(null, id);
		expect(idsOf(view)).toEqual([first, second]);
		expect(view.collection.itemCount).toBe(2);
		expect(view.items[0]?.submission?.id).toBe(first);
		expect(view.items[0]?.hidden).toBe(false);
		// The cover falls back to the first item's thumbnail.
		expect(view.collection.cover).toBe(
			String(view.items[0]?.submission?.thumbnail)
		);
		expect(view.collection.thumbnails).toHaveLength(2);

		expect((await remove(owner, id, first)).body).toEqual({ itemCount: 1 });
		expect((await remove(owner, id, first)).body).toEqual({ itemCount: 1 });
		expect(idsOf(await detail(null, id))).toEqual([second]);
	});

	test("only the owner changes items; closed and deleted submissions are refused", async () => {
		const id = await create(owner);
		const sub = await seedSubmission(author);
		for (const user of [other, mod, author]) {
			// biome-ignore lint/performance/noAwaitInLoops: one actor after the other
			const refused = await add(user, id, sub);
			expect(refused.status).toBe(403);
			expect((await remove(user, id, sub)).status).toBe(403);
		}
		expect((await add(null, id, sub)).status).toBe(401);

		const closed = await seedSubmission(author, { result: "closed_mod" });
		const refused = await add(owner, id, closed);
		expect(refused.status).toBe(409);
		expect(refused.code).toBe("SUBMISSION_CLOSED");
		const deleted = await seedSubmission(author, { deleted: true });
		expect((await add(owner, id, deleted)).status).toBe(404);
		const missing = String(new mongoose.Types.ObjectId());
		expect((await add(owner, id, missing)).status).toBe(404);
		expect((await add(owner, missing, sub)).status).toBe(404);
		expect((await add(owner, id, "nope")).status).toBe(400);
		expect((await detail(owner, id)).items).toEqual([]);
	});

	test(`a collection holds at most ${WORKSHOP_COLLECTION_ITEMS_MAX} submissions`, async () => {
		const id = await create(owner);
		const items = Array.from({ length: WORKSHOP_COLLECTION_ITEMS_MAX }, () => ({
			addedAt: new Date(),
			submissionId: new mongoose.Types.ObjectId(),
		}));
		await WorkshopCollectionModel.updateOne(
			{ _id: id },
			{ $set: { itemCount: items.length, items } }
		);
		const sub = await seedSubmission(author);
		const full = await add(owner, id, sub);
		expect(full.status).toBe(409);
		expect(full.code).toBe("COLLECTION_FULL");
		const stored = await WorkshopCollectionModel.findById(id).lean();
		expect(stored?.items).toHaveLength(WORKSHOP_COLLECTION_ITEMS_MAX);
	});
});

describe("PUT /collections/:id/order", () => {
	test("takes the whole order and reads back in it", async () => {
		const { id, subs } = await shelf(4);
		const [a, b, c, d] = subs as [string, string, string, string];
		const moved = await reorder(owner, id, [d, a, c, b]);
		expect(moved.status).toBe(200);
		expect(moved.body).toEqual({ itemCount: 4 });
		expect(idsOf(await detail(null, id))).toEqual([d, a, c, b]);
	});

	test("refuses anything but the same set of ids, each once", async () => {
		const { id, subs } = await shelf(3);
		const [a, b, c] = subs as [string, string, string];
		const stranger = await seedSubmission(author);
		const bad: string[][] = [
			[a, b], // one missing
			[a, b, c, stranger], // one extra
			[a, b, stranger], // a foreign id
			[a, a, b], // a duplicate hiding a missing one
			[a, b, c, c], // a duplicate
			[],
		];
		for (const order of bad) {
			// biome-ignore lint/performance/noAwaitInLoops: one request after the other
			const refused = await reorder(owner, id, order);
			expect(refused.status).toBe(422);
			expect(refused.code).toBe("INVALID_ORDER");
		}
		expect((await reorder(owner, id, ["nope"])).status).toBe(400);
		expect((await reorder(other, id, [c, b, a])).status).toBe(403);
		expect((await reorder(null, id, [c, b, a])).status).toBe(401);
		expect(idsOf(await detail(null, id))).toEqual([a, b, c]);
	});
});

describe("submissions that are gone", () => {
	test("deleted and closed submissions drop out for visitors, not for the owner", async () => {
		const { id, subs } = await shelf(3);
		const [kept, deleted, closed] = subs as [string, string, string];
		await WorkshopSubmissionModel.updateOne(
			{ _id: deleted },
			{ $set: { deleted: true } }
		);
		await WorkshopSubmissionModel.updateOne(
			{ _id: closed },
			{ $set: { result: "closed" } }
		);

		for (const viewer of [null, other, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: one viewer after the other
			const view = await detail(viewer, id);
			expect(idsOf(view)).toEqual([kept]);
			expect(view.hiddenCount).toBe(2);
			expect(view.collection.thumbnails).toHaveLength(1);
		}

		const mine = await detail(owner, id);
		expect(idsOf(mine)).toEqual([kept, deleted, closed]);
		expect(mine.hiddenCount).toBe(0);
		expect(mine.items.map((item) => item.hidden)).toEqual([false, true, true]);
		expect(mine.items[1]?.submission).toBeNull();
		expect(mine.items[2]?.submission?.result).toBe("closed");

		// The owner can still reorder and remove what is gone.
		expect((await reorder(owner, id, [closed, deleted, kept])).status).toBe(
			200
		);
		expect((await remove(owner, id, deleted)).body).toEqual({ itemCount: 2 });
		expect(idsOf(await detail(owner, id))).toEqual([closed, kept]);
		expect(idsOf(await detail(null, id))).toEqual([kept]);
	});
});

describe("around a submission", () => {
	test('"In N collections" counts public ones; "mine" marks what holds it', async () => {
		const sub = await seedSubmission(author);
		const open = await create(owner, { title: "Open" });
		const quiet = await create(owner, { visibility: "unlisted" });
		const empty = await create(owner, { title: "Empty" });
		await add(owner, open, sub);
		await add(owner, quiet, sub);
		const foreign = await create(other, { title: "Theirs" });
		await add(other, foreign, sub);

		const page = await call<WorkshopDetail>(
			"GET",
			`/submissions/${sub}?view=0`,
			null
		);
		expect(page.body.collections.count).toBe(2);
		expect(page.body.collections.top.map((c) => c.id).sort()).toEqual(
			[open, foreign].sort()
		);

		const mine = await call<MyCollections>(
			"GET",
			`/collections/mine?submission=${sub}`,
			owner
		);
		const marks = new Map(mine.body.items.map((c) => [c.id, c.contains]));
		expect(marks.get(open)).toBe(true);
		expect(marks.get(quiet)).toBe(true);
		expect(marks.get(empty)).toBe(false);
		expect(marks.has(foreign)).toBe(false);
	});

	test("votes on its items move a collection's score (the Top sort)", async () => {
		const voter = await makeUser();
		const liked = await seedSubmission(author);
		const disliked = await seedSubmission(author);
		const good = await create(owner, { title: "Good ones" });
		const bad = await create(owner, { title: "Bad ones" });
		await add(owner, good, liked);
		await call("PUT", `/submissions/${liked}/vote`, voter, { value: 1 });
		await call("PUT", `/submissions/${disliked}/vote`, voter, { value: -1 });
		// Added after the vote: it brings its score along.
		await add(owner, bad, disliked);

		const scoreOf = async (id: string) =>
			(await WorkshopCollectionModel.findById(id).lean())?.score;
		expect(await scoreOf(good)).toBe(1);
		expect(await scoreOf(bad)).toBe(-1);
		const top = await call<CollectionList>(
			"GET",
			`/collections?sort=top&by=${owner.steamId}`,
			null
		);
		const ids = top.body.items.map((item) => item.id);
		expect(ids.indexOf(good)).toBeLessThan(ids.indexOf(bad));

		// The recount job agrees with the running numbers, and repairs them.
		await WorkshopCollectionModel.updateOne(
			{ _id: oid(good) },
			{ $set: { favouriteCount: 4, itemCount: 9, score: 77 } }
		);
		await recountWorkshopSocial();
		expect(await WorkshopCollectionModel.findById(good).lean()).toMatchObject({
			favouriteCount: 0,
			itemCount: 1,
			score: 1,
		});
		expect(await scoreOf(bad)).toBe(-1);
		await remove(owner, bad, disliked);
		expect(await scoreOf(bad)).toBe(0);
	});
});
