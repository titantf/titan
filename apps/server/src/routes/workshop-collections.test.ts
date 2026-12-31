// HTTP tests of workshop collections: create / edit / delete with the
// ownership matrix (owner, another player, moderator, signed out), unlisted
// collections, the staff takedown and feature, favourites of a collection,
// the list (sorts, search, by maker) and the per-player limit.
// Items, order and hidden submissions: ./workshop-collection-items.test.ts.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	type CollectionDetail,
	type CollectionList,
	type FeaturedCollections,
	type SetFavouriteResult,
	WORKSHOP_COLLECTIONS_MAX,
} from "@hype/contracts/workshop-social";

import { clearTestDatabase } from "../testing/db";
import {
	call,
	db,
	makeUser,
	oid,
	type TestUser,
} from "../testing/workshop-social";

const { mongoose, NotificationModel, ServerLogModel, WorkshopCollectionModel } =
	db;

let owner: TestUser;
let other: TestUser;
let mod: TestUser;

const create = (user: TestUser | null, body: Record<string, unknown> = {}) =>
	call<{ id: string }>("POST", "/collections", user, {
		title: "Winter picks",
		...body,
	});
const detail = (user: TestUser | null, id: string) =>
	call<CollectionDetail>("GET", `/collections/${id}`, user);
const list = (user: TestUser | null, query = "") =>
	call<CollectionList>("GET", `/collections${query}`, user);
const idsOf = (reply: { body: CollectionList }) =>
	reply.body.items.map((item) => item.id);

beforeAll(async () => {
	owner = await makeUser();
	other = await makeUser();
	mod = await makeUser("mod");
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("create, read, edit, delete", () => {
	test("the owner creates, edits and reads it back", async () => {
		const made = await create(owner, {
			cover: "https://img.test/cover.png",
			description: "Maps for **snow** days.",
		});
		expect(made.status).toBe(201);
		const { id } = made.body;

		const read = await detail(null, id);
		expect(read.status).toBe(200);
		expect(read.body.collection).toMatchObject({
			cover: "https://img.test/cover.png",
			coverUrl: "https://img.test/cover.png",
			description: "Maps for **snow** days.",
			favouriteCount: 0,
			featured: false,
			itemCount: 0,
			title: "Winter picks",
			visibility: "public",
		});
		expect(read.body.collection.descriptionHtml).toContain(
			"<strong>snow</strong>"
		);
		expect(read.body.collection.author.id).toBe(owner.id);
		expect(read.body.permissions).toEqual({
			canEdit: false,
			canFeature: false,
			canTakeDown: false,
		});
		expect((await detail(owner, id)).body.permissions.canEdit).toBe(true);
		expect((await detail(mod, id)).body.permissions).toEqual({
			canEdit: false,
			canFeature: true,
			canTakeDown: true,
		});

		const edited = await call("PATCH", `/collections/${id}`, owner, {
			cover: "",
			description: "",
			title: "Snow day maps",
			visibility: "unlisted",
		});
		expect(edited.status).toBe(200);
		expect((await detail(owner, id)).body.collection).toMatchObject({
			cover: "",
			description: "",
			title: "Snow day maps",
			visibility: "unlisted",
		});
	});

	test("an edit changes only the fields it sends", async () => {
		const { id } = (
			await create(owner, {
				cover: "https://img.test/cover.png",
				description: "Before",
			})
		).body;
		const patch = (body: Record<string, unknown>) =>
			call("PATCH", `/collections/${id}`, owner, body);
		// One tab hides it, the other only has a new description.
		expect((await patch({ visibility: "unlisted" })).status).toBe(200);
		expect((await patch({ description: "After" })).status).toBe(200);
		expect((await detail(owner, id)).body.collection).toMatchObject({
			cover: "https://img.test/cover.png",
			description: "After",
			title: "Winter picks",
			visibility: "unlisted",
		});
		expect((await patch({ title: "  " })).status).toBe(400);
	});

	test("validation: a title is required, the cover must be an http(s) URL", async () => {
		expect((await create(owner, { title: "   " })).status).toBe(400);
		expect((await create(owner, { title: "x".repeat(81) })).status).toBe(400);
		expect((await create(owner, { cover: "javascript:alert(1)" })).status).toBe(
			400
		);
		expect((await create(owner, { visibility: "private" })).status).toBe(400);
		expect((await create(null)).status).toBe(401);
		expect((await detail(null, "nope")).status).toBe(400);
		expect(
			(await detail(null, String(new mongoose.Types.ObjectId()))).status
		).toBe(404);
	});

	test("only the owner edits or deletes; a moderator needs the takedown", async () => {
		const { id } = (await create(owner)).body;
		const body = { title: "Hijacked" };
		for (const user of [other, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: one actor after the other
			const patch = await call("PATCH", `/collections/${id}`, user, body);
			expect(patch.status).toBe(403);
			expect(patch.code).toBe("FORBIDDEN");
			expect((await call("DELETE", `/collections/${id}`, user)).status).toBe(
				403
			);
			expect(
				(await call("PUT", `/collections/${id}/order`, user, { order: [] }))
					.status
			).toBe(403);
		}
		expect((await call("PATCH", `/collections/${id}`, null, body)).status).toBe(
			401
		);
		expect((await call("DELETE", `/collections/${id}`, null)).status).toBe(401);
		expect((await detail(null, id)).body.collection.title).toBe("Winter picks");

		const gone = await call("DELETE", `/collections/${id}`, owner);
		expect(gone.status).toBe(200);
		expect((await detail(owner, id)).status).toBe(404);
		expect(idsOf(await list(null, "?sort=new"))).not.toContain(id);
		expect(
			(await call("PATCH", `/collections/${id}`, owner, body)).status
		).toBe(404);
	});

	test("a moderator takes one down with a reason; the owner is told", async () => {
		const { id } = (await create(owner, { title: "Spam links" })).body;
		const path = `/collections/${id}/takedown`;
		expect((await call("POST", path, other, { reason: "spam" })).status).toBe(
			403
		);
		expect((await call("POST", path, null, { reason: "spam" })).status).toBe(
			401
		);
		expect((await call("POST", path, mod, { reason: "" })).status).toBe(400);
		expect((await detail(null, id)).status).toBe(200);

		const logsBefore = await ServerLogModel.countDocuments({});
		const down = await call("POST", path, mod, { reason: "Advertising" });
		expect(down.status).toBe(200);
		expect((await detail(owner, id)).status).toBe(404);
		expect(await ServerLogModel.countDocuments({})).toBe(logsBefore + 1);
		const stored = await WorkshopCollectionModel.findById(id).lean();
		expect(stored).toMatchObject({ deleted: true, remarks: "Advertising" });
		expect(String(stored?.deletedById)).toBe(mod.id);
		const note = await NotificationModel.findOne({
			recipientId: oid(owner.id),
			type: "workshop.collection_removed",
		}).lean();
		expect(note?.message).toContain("Advertising");
	});

	test("two moderators at once: one takes it down, the owner hears it once", async () => {
		const maker = await makeUser();
		const second = await makeUser("mod");
		const { id } = (await create(maker, { title: "Twice removed" })).body;
		const path = `/collections/${id}/takedown`;
		const logsBefore = await ServerLogModel.countDocuments({});
		const replies = await Promise.all([
			call("POST", path, mod, { reason: "First" }),
			call("POST", path, second, { reason: "Second" }),
		]);
		expect(replies.map((reply) => reply.status).sort()).toEqual([200, 404]);
		expect(await ServerLogModel.countDocuments({})).toBe(logsBefore + 1);
		const notes = await NotificationModel.find({
			recipientId: oid(maker.id),
			type: "workshop.collection_removed",
		}).lean();
		expect(notes).toHaveLength(1);
		const stored = await WorkshopCollectionModel.findById(id).lean();
		expect(notes[0]?.message).toContain(String(stored?.remarks));
	});

	test(`a player owns at most ${WORKSHOP_COLLECTIONS_MAX} collections`, async () => {
		const hoarder = await makeUser();
		await WorkshopCollectionModel.insertMany(
			Array.from({ length: WORKSHOP_COLLECTIONS_MAX }, (_, i) => ({
				title: `Collection ${i}`,
				userId: oid(hoarder.id),
			}))
		);
		const full = await create(hoarder);
		expect(full.status).toBe(409);
		expect(full.code).toBe("COLLECTIONS_LIMIT");
		// Deleting one makes room: deleted collections do not count.
		const one = await WorkshopCollectionModel.findOne({
			userId: oid(hoarder.id),
		}).lean();
		await call("DELETE", `/collections/${one?._id}`, hoarder);
		expect((await create(hoarder)).status).toBe(201);
		expect((await create(hoarder)).status).toBe(409);
	});
});

describe("lists", () => {
	test("unlisted collections are read by link and never listed", async () => {
		const maker = await makeUser();
		const open = (await create(maker, { title: "Open shelf" })).body.id;
		const hidden = (
			await create(maker, { title: "Quiet shelf", visibility: "unlisted" })
		).body.id;

		expect((await detail(null, hidden)).status).toBe(200);
		expect((await detail(other, hidden)).body.collection.visibility).toBe(
			"unlisted"
		);
		for (const query of [
			"?sort=new",
			"?sort=top",
			"?sort=favourites",
			`?by=${maker.steamId}`,
			"?search=shelf",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one list after the other
			const ids = idsOf(await list(maker, query));
			expect(ids).toContain(open);
			expect(ids).not.toContain(hidden);
		}
		// The maker still finds it under "mine".
		const mine = await call<{ items: { id: string; visibility: string }[] }>(
			"GET",
			"/collections/mine",
			maker
		);
		expect(mine.body.items.map((item) => item.id)).toEqual([hidden, open]);
		expect((await call("GET", "/collections/mine", null)).status).toBe(401);
		expect(idsOf(await list(maker, "?scope=mine&sort=new"))).toEqual([
			hidden,
			open,
		]);
		expect(idsOf(await list(other, "?scope=mine"))).not.toContain(hidden);
		expect((await list(null, "?scope=mine")).status).toBe(401);
	});

	test("by maker, search and the three sorts", async () => {
		const maker = await makeUser();
		const word = `shelfword${Date.now()}`;
		const make = async (title: string, set: Record<string, number>) => {
			const { id } = (await create(maker, { title: `${title} ${word}` })).body;
			await WorkshopCollectionModel.updateOne({ _id: id }, { $set: set });
			return id;
		};
		const loved = await make("Loved", { favouriteCount: 9, score: 1 });
		const strong = await make("Strong", { favouriteCount: 1, score: 50 });
		const fresh = await make("Fresh", { favouriteCount: 0, score: 0 });

		const by = `?by=${maker.steamId}`;
		expect(idsOf(await list(null, `${by}&sort=new`))).toEqual([
			fresh,
			strong,
			loved,
		]);
		expect(idsOf(await list(null, `${by}&sort=top`))).toEqual([
			strong,
			loved,
			fresh,
		]);
		expect(idsOf(await list(null, `${by}&sort=favourites`))).toEqual([
			loved,
			strong,
			fresh,
		]);
		const found = await list(null, `?search=${word}&sort=top`);
		expect(found.body.total).toBe(3);
		expect(idsOf(await list(null, `?search=Loved%20${word}`))).toEqual([loved]);
		expect(idsOf(await list(null, "?by=76561190000000000"))).toEqual([]);
		expect((await list(null, "?by=abc")).status).toBe(400);
		expect((await list(null, "?sort=random")).status).toBe(400);
	});
});

describe("feature and favourite", () => {
	test("only a moderator features, and only a public collection", async () => {
		const maker = await makeUser();
		const { id } = (await create(maker, { title: "Staff pick" })).body;
		const path = `/collections/${id}/featured`;
		for (const user of [maker, other]) {
			// biome-ignore lint/performance/noAwaitInLoops: one actor after the other
			const refused = await call("PUT", path, user, { featured: true });
			expect(refused.status).toBe(403);
		}
		expect((await call("PUT", path, null, { featured: true })).status).toBe(
			401
		);

		const logsBefore = await ServerLogModel.countDocuments({});
		const on = await call("PUT", path, mod, { featured: true });
		expect(on.status).toBe(200);
		expect(on.body).toEqual({ featured: true });
		expect(await ServerLogModel.countDocuments({})).toBe(logsBefore + 1);
		const row = await call<FeaturedCollections>(
			"GET",
			"/collections/featured",
			null
		);
		expect(row.body.items.map((item) => item.id)).toContain(id);
		expect((await detail(null, id)).body.collection.featured).toBe(true);

		// Going unlisted takes it out of the row; unlisted cannot be featured.
		await call("PATCH", `/collections/${id}`, maker, {
			title: "Staff pick",
			visibility: "unlisted",
		});
		const after = await call<FeaturedCollections>(
			"GET",
			"/collections/featured",
			null
		);
		expect(after.body.items.map((item) => item.id)).not.toContain(id);
		const refused = await call("PUT", path, mod, { featured: true });
		expect(refused.status).toBe(409);
		expect(refused.code).toBe("COLLECTION_UNLISTED");
	});

	test("favouriting a collection: toggle, count, my list", async () => {
		const maker = await makeUser();
		const fan = await makeUser();
		const { id } = (await create(maker, { title: "Fan favourite" })).body;
		const path = `/collections/${id}/favourite`;
		const set = (user: TestUser | null, favourited: boolean) =>
			call<SetFavouriteResult>("PUT", path, user, { favourited });

		expect((await set(null, true)).status).toBe(401);
		expect((await set(fan, true)).body).toEqual({
			favouriteCount: 1,
			favourited: true,
		});
		expect((await set(fan, true)).body.favouriteCount).toBe(1);
		expect((await set(other, true)).body.favouriteCount).toBe(2);
		expect((await detail(fan, id)).body.collection).toMatchObject({
			favouriteCount: 2,
			myFavourite: true,
		});
		expect((await detail(null, id)).body.collection.myFavourite).toBe(false);

		const mine = await call<CollectionList>(
			"GET",
			"/favourites/collections",
			fan
		);
		expect(idsOf(mine)).toEqual([id]);
		expect(mine.body.items[0]?.myFavourite).toBe(true);

		expect((await set(fan, false)).body).toEqual({
			favouriteCount: 1,
			favourited: false,
		});
		// A deleted collection drops out of the list and cannot be favourited.
		await call("DELETE", `/collections/${id}`, maker);
		expect(
			idsOf(await call<CollectionList>("GET", "/favourites/collections", other))
		).toEqual([]);
		expect((await set(fan, true)).status).toBe(404);
	});
});
