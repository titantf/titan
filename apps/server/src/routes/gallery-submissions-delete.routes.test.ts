// HTTP tests of a player deleting their own screenshot submission
// (DELETE /api/gallery/submissions/:id): pending and turned down ones go,
// with the kept file; someone else's is "not found"; one on the wall stays. A
// deleted one still counts for the daily limit.
import { describe, expect, test } from "bun:test";

import {
	GALLERY_SUBMISSION_ERROR_CODES as CODES,
	GALLERY_SUBMISSION_LIMITS as LIMITS,
} from "@hype/contracts/gallery-submissions";
import {
	galleryDeleteResultSchema,
	galleryMySubmissionsSchema,
} from "@hype/contracts/gallery-submissions-schemas";

import {
	accept,
	call,
	db,
	expectError,
	makeUser,
	newShot,
	pending,
	registerSubmissionSuite,
	reject,
	type SessionUser,
	submit,
	submitted,
} from "../services/gallery/testing/kit";

const { pendingKey } = await import("../services/gallery/submissions-storage");

registerSubmissionSuite();

const mine = async (user: SessionUser) =>
	galleryMySubmissionsSchema
		.parse(await (await call("GET", "/mine", user)).json())
		.items.map((item) => item.id);

const usedToday = async (user: SessionUser) =>
	galleryMySubmissionsSchema.parse(
		await (await call("GET", "/mine", user)).json()
	).usedToday;

const remove = (user: SessionUser | null, id: string) =>
	call("DELETE", `/${id}`, user);

describe("delete your own submission", () => {
	test("pending: gone from the list, the queue and the bucket", async () => {
		const [owner, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const kept = await submitted(owner);
		const sent = await submitted(owner);
		expect(pending.has(pendingKey(sent.id))).toBe(true);

		const res = await remove(owner, sent.id);
		expect(res.status).toBe(200);
		expect(galleryDeleteResultSchema.parse(await res.json())).toEqual({
			deleted: true,
		});
		expect(pending.has(pendingKey(sent.id))).toBe(false);
		expect(await db.GallerySubmissionModel.exists({ _id: sent.id })).toBe(null);
		expect(await mine(owner)).toEqual([kept.id]);
		// Staff can no longer decide on it.
		await expectError(await accept(mod, sent.id), 404, CODES.notFound);
		await expectError(await remove(owner, sent.id), 404, CODES.notFound);
	});

	test("turned down: gone from the list", async () => {
		const [owner, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const sent = await submitted(owner);
		expect((await reject(mod, sent.id)).status).toBe(200);
		expect(await mine(owner)).toEqual([sent.id]);

		expect((await remove(owner, sent.id)).status).toBe(200);
		expect(await mine(owner)).toEqual([]);
	});

	test("someone else's: 404 like a missing one, for staff too", async () => {
		const [owner, stranger, mod] = await Promise.all([
			makeUser(),
			makeUser(),
			makeUser("mod"),
		]);
		const sent = await submitted(owner);
		for (const user of [stranger, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: one caller after another
			await expectError(await remove(user, sent.id), 404, CODES.notFound);
		}
		await expectError(
			await remove(owner, "0123456789abcdef01234567"),
			404,
			CODES.notFound
		);
		expect(await mine(owner)).toEqual([sent.id]);
		expect(pending.has(pendingKey(sent.id))).toBe(true);
	});

	test("on the wall: refused, and it stays", async () => {
		const [owner, mod] = await Promise.all([makeUser(), makeUser("mod")]);
		const sent = await submitted(owner);
		expect((await accept(mod, sent.id)).status).toBe(200);

		const message = await expectError(
			await remove(owner, sent.id),
			409,
			CODES.alreadyDecided
		);
		expect(message).toContain("on the wall");
		expect(await mine(owner)).toEqual([sent.id]);
	});

	test("signed out 401, a bad id 400", async () => {
		const owner = await makeUser();
		const sent = await submitted(owner);
		await expectError(await remove(null, sent.id), 401, "UNAUTHORIZED");
		await expectError(
			await remove(owner, "not-an-id"),
			400,
			"VALIDATION_ERROR"
		);
		expect(await mine(owner)).toEqual([sent.id]);
	});
});

describe("the daily limit", () => {
	test("a deleted one still counts for the day", async () => {
		const owner = await makeUser();
		const ids: string[] = [];
		for (let i = 0; i < LIMITS.perDay; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one upload after another
			ids.push((await submitted(owner)).id);
		}
		// Two at once: both are counted.
		const [first = "", second = "", ...rest] = ids;
		const both = await Promise.all([
			remove(owner, first),
			remove(owner, second),
		]);
		expect(both.map((res) => res.status)).toEqual([200, 200]);
		for (const id of rest) {
			// biome-ignore lint/performance/noAwaitInLoops: one after another
			expect((await remove(owner, id)).status).toBe(200);
		}
		// A second try of the same one is not counted again.
		await expectError(await remove(owner, first), 404, CODES.notFound);

		expect(await mine(owner)).toEqual([]);
		expect(await usedToday(owner)).toBe(LIMITS.perDay);
		await expectError(await submit(owner, newShot()), 429, CODES.dailyLimit);
		// Somebody else's day is untouched.
		expect(await usedToday(await makeUser())).toBe(0);
	});

	test("one sent in on an earlier day does not count today", async () => {
		const owner = await makeUser();
		const sent = await submitted(owner);
		// The raw collection: Mongoose never changes `createdAt`.
		await db.GallerySubmissionModel.collection.updateOne(
			{ _id: new db.mongoose.Types.ObjectId(sent.id) },
			{ $set: { createdAt: new Date(Date.now() - 2 * 86_400_000) } }
		);
		expect((await remove(owner, sent.id)).status).toBe(200);
		expect(await usedToday(owner)).toBe(0);
	});

	test("the count goes by itself when the day is over", async () => {
		const owner = await makeUser();
		const sent = await submitted(owner);
		expect((await remove(owner, sent.id)).status).toBe(200);
		const rows = await db.RateLimitModel.find({
			key: { $regex: `^gallery\\.submissions\\.deleted:${owner.id}:` },
		}).lean<{ count: number; resetAt: Date }[]>();
		expect(rows.map((row) => row.count)).toEqual([1]);
		const left = (rows[0]?.resetAt.getTime() ?? 0) - Date.now();
		expect(left).toBeGreaterThan(0);
		expect(left).toBeLessThanOrEqual(86_400_000);
	});
});
