// HTTP tests of workshop favourites: the explicit toggle, the denormalised
// count under concurrency, `myFavourite` in lists, "my favourites" (newest
// first, deleted ones drop out), the "My favourites" list filter and the cap.
import { afterAll, describe, expect, test } from "bun:test";
import type { WorkshopDetail, WorkshopList } from "@hype/contracts/workshop";
import type {
	FavouriteSubmissionList,
	SetFavouriteResult,
} from "@hype/contracts/workshop-social";
import { WORKSHOP_FAVOURITES_MAX } from "@hype/contracts/workshop-social";

import { clearTestDatabase } from "../testing/db";
import type { TestUser } from "../testing/workshop-social";
import {
	call,
	db,
	makeUser,
	makeUsers,
	oid,
	seedSubmission,
} from "../testing/workshop-social";

const { mongoose, WorkshopFavouriteModel, WorkshopSubmissionModel } = db;

const favourite = (user: TestUser | null, id: string, favourited: unknown) =>
	call<SetFavouriteResult>("PUT", `/submissions/${id}/favourite`, user, {
		favourited,
	});

const countOf = async (id: string) =>
	(await WorkshopSubmissionModel.findById(id).lean())?.favouriteCount;

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("PUT /submissions/:id/favourite", () => {
	test("sets the target state and keeps the count", async () => {
		const owner = await makeUser();
		const fan = await makeUser();
		const id = await seedSubmission(owner);

		const on = await favourite(fan, id, true);
		expect(on.status).toBe(200);
		expect(on.body).toEqual({ favouriteCount: 1, favourited: true });
		// A retry of the same state never flips it back or counts twice.
		expect((await favourite(fan, id, true)).body).toEqual({
			favouriteCount: 1,
			favourited: true,
		});
		// You may favourite your own submission.
		expect((await favourite(owner, id, true)).body.favouriteCount).toBe(2);
		expect(await countOf(id)).toBe(2);

		const off = await favourite(fan, id, false);
		expect(off.body).toEqual({ favouriteCount: 1, favourited: false });
		expect((await favourite(fan, id, false)).body.favouriteCount).toBe(1);
		expect(await countOf(id)).toBe(1);
		expect(
			await WorkshopFavouriteModel.countDocuments({ targetId: oid(id) })
		).toBe(1);
	});

	test("needs a session, a boolean and a submission that exists", async () => {
		const owner = await makeUser();
		const fan = await makeUser();
		const id = await seedSubmission(owner);
		expect((await favourite(null, id, true)).status).toBe(401);
		expect((await favourite(fan, id, "yes")).status).toBe(400);
		const gone = await seedSubmission(owner, { deleted: true });
		const refused = await favourite(fan, gone, true);
		expect(refused.status).toBe(404);
		expect(
			(await favourite(fan, String(new mongoose.Types.ObjectId()), true)).status
		).toBe(404);
		expect(await countOf(gone)).toBe(0);
	});

	test("concurrent favourites by many players and double clicks count right", async () => {
		const owner = await makeUser();
		const fans = await makeUsers(10);
		const id = await seedSubmission(owner);
		const replies = await Promise.all([
			...fans.map((fan) => favourite(fan, id, true)),
			...fans.slice(0, 3).map((fan) => favourite(fan, id, true)),
		]);
		expect(replies.every((r) => r.status === 200)).toBe(true);
		expect(await countOf(id)).toBe(10);
		expect(
			await WorkshopFavouriteModel.countDocuments({ targetId: oid(id) })
		).toBe(10);
		await Promise.all(fans.slice(0, 4).map((fan) => favourite(fan, id, false)));
		expect(await countOf(id)).toBe(6);
	});

	test(`a player keeps at most ${WORKSHOP_FAVOURITES_MAX} favourites`, async () => {
		const owner = await makeUser();
		const fan = await makeUser();
		const userId = oid(fan.id);
		await WorkshopFavouriteModel.insertMany(
			Array.from({ length: WORKSHOP_FAVOURITES_MAX }, () => ({
				kind: "submission",
				targetId: new mongoose.Types.ObjectId(),
				userId,
			}))
		);
		const id = await seedSubmission(owner);
		const full = await favourite(fan, id, true);
		expect(full.status).toBe(409);
		expect(full.code).toBe("FAVOURITES_LIMIT");
		expect(await countOf(id)).toBe(0);

		// Removing one makes room again; the cap is per kind.
		const one = await WorkshopFavouriteModel.findOne({ userId }).lean();
		await favourite(fan, String(one?.targetId), false);
		expect((await favourite(fan, id, true)).status).toBe(200);
		expect(
			await WorkshopFavouriteModel.countDocuments({
				kind: "submission",
				userId,
			})
		).toBe(WORKSHOP_FAVOURITES_MAX);
		// Already at the cap: the one you have can still be set again.
		expect((await favourite(fan, id, true)).status).toBe(200);
	});
});

describe("favourites in lists", () => {
	test("cards, the detail and the filter carry the viewer's favourites", async () => {
		const owner = await makeUser();
		const fan = await makeUser();
		const liked = await seedSubmission(owner, { title: "Liked" });
		const other = await seedSubmission(owner, { title: "Other" });
		await favourite(fan, liked, true);

		const list = await call<WorkshopList>("GET", "/submissions?sort=new", fan);
		const card = (id: string) => list.body.items.find((i) => i.id === id);
		expect(card(liked)).toMatchObject({ favouriteCount: 1, myFavourite: true });
		expect(card(other)).toMatchObject({
			favouriteCount: 0,
			myFavourite: false,
		});

		const anonymous = await call<WorkshopList>(
			"GET",
			"/submissions?sort=new",
			null
		);
		expect(anonymous.body.items.find((i) => i.id === liked)?.myFavourite).toBe(
			false
		);

		const detail = await call<WorkshopDetail>(
			"GET",
			`/submissions/${liked}?view=0`,
			fan
		);
		expect(detail.body).toMatchObject({ favouriteCount: 1, myFavourite: true });

		const mine = await call<WorkshopList>(
			"GET",
			"/submissions?scope=favourites",
			fan
		);
		expect(mine.body.items.map((i) => i.id)).toEqual([liked]);
		expect(mine.body.total).toBe(1);
	});

	test("most favourited sorts by the count", async () => {
		const owner = await makeUser();
		const word = `favsort${Date.now()}`;
		const seed = (favouriteCount: number) =>
			seedSubmission(owner, { favouriteCount, tags: [word] });
		const two = await seed(2);
		const nine = await seed(9);
		const none = await seed(0);
		const list = await call<WorkshopList>(
			"GET",
			`/submissions?sort=favourites&search=${word}`,
			null
		);
		expect(list.body.items.map((i) => i.id)).toEqual([nine, two, none]);
	});

	test("GET /favourites/submissions lists mine, newest first, without deleted ones", async () => {
		const owner = await makeUser();
		const fan = await makeUser();
		const first = await seedSubmission(owner);
		const second = await seedSubmission(owner);
		const third = await seedSubmission(owner);
		for (const id of [first, second, third]) {
			// biome-ignore lint/performance/noAwaitInLoops: the order of favouriting is the point
			await favourite(fan, id, true);
		}
		await WorkshopSubmissionModel.updateOne(
			{ _id: second },
			{ $set: { deleted: true } }
		);

		const page = await call<FavouriteSubmissionList>(
			"GET",
			"/favourites/submissions",
			fan
		);
		expect(page.status).toBe(200);
		expect(page.body.items.map((i) => i.id)).toEqual([third, first]);
		expect(page.body.items.every((i) => i.myFavourite)).toBe(true);
		expect(page.body.total).toBe(2);

		// Someone else's list is their own; signed out there is none.
		const stranger = await call<FavouriteSubmissionList>(
			"GET",
			"/favourites/submissions",
			owner
		);
		expect(stranger.body.items).toEqual([]);
		expect((await call("GET", "/favourites/submissions", null)).status).toBe(
			401
		);

		// A favourite of a deleted submission can still be removed.
		const off = await favourite(fan, second, false);
		expect(off.status).toBe(200);
		expect(off.body.favourited).toBe(false);
	});
});
