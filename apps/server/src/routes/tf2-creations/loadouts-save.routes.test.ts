// HTTP checks of the saved list's writes: PUT
// /api/tf2/creations/loadouts/:slug/save adds someone else's loadout to my
// list and DELETE …/:slug/save takes it off. Sign-in, whose list it is (the
// session user's, never a request field), what can be saved, the list's cap,
// the per-account rate limit and the exact answers.
import { describe, expect, test } from "bun:test";

import {
	MAX_SAVES_PER_KIND,
	saveStateSchema,
} from "@hype/contracts/tf2-creations/common";

import {
	ban,
	call,
	db,
	exhaustLimit,
	expectError,
	makeUser,
	NO_SUCH_SLUG,
	ok,
	registerCreationsSuite,
	saveLoadout,
	saveToList,
} from "./testing/kit";

registerCreationsSuite();

interface SaveState {
	saveCount: number;
	saved: boolean;
}

const savesOf = (creationId: string) =>
	db.Tf2CreationSaveModel.find({ creationId }).lean();

describe("PUT /loadouts/:slug/save", () => {
	test("adds it to the session user's list and answers the new count", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const saved = await saveLoadout(author);
		const res = await call("PUT", `/${saved.slug}/save`, reader);
		const body = await ok<SaveState>(res);
		expect(body).toEqual({ saveCount: 1, saved: true });
		expect(saveStateSchema.parse(body)).toEqual(body);
		const rows = await savesOf(saved.id);
		expect(rows.map((row) => [row.userId.toString(), row.kind])).toEqual([
			[reader.id, "loadout"],
		]);
	});

	test("saving twice is one save; two readers count twice", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const second = await makeUser();
		const saved = await saveLoadout(author, { visibility: "unlisted" });
		await saveToList(reader, saved.slug);
		expect(
			await ok<SaveState>(await call("PUT", `/${saved.slug}/save`, reader))
		).toEqual({ saveCount: 1, saved: true });
		expect(
			await ok<SaveState>(await call("PUT", `/${saved.slug}/save`, second))
		).toEqual({ saveCount: 2, saved: true });
		expect(await savesOf(saved.id)).toHaveLength(2);
	});

	test("signed out is 401 and nothing is saved", async () => {
		const author = await makeUser();
		const saved = await saveLoadout(author);
		await expectError(
			await call("PUT", `/${saved.slug}/save`),
			401,
			"UNAUTHORIZED"
		);
		expect(await savesOf(saved.id)).toEqual([]);
	});

	test("a user in the body is ignored: the list is the session user's", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const other = await makeUser();
		const saved = await saveLoadout(author);
		await ok(
			await call("PUT", `/${saved.slug}/save`, reader, {
				body: { userId: other.id },
			})
		);
		const rows = await savesOf(saved.id);
		expect(rows.map((row) => row.userId.toString())).toEqual([reader.id]);
	});

	test("my own is 403 OWN_CREATION; a private or unknown one is 404", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const mine = await saveLoadout(author);
		const hidden = await saveLoadout(author, { visibility: "private" });
		await expectError(
			await call("PUT", `/${mine.slug}/save`, author),
			403,
			"OWN_CREATION"
		);
		await expectError(
			await call("PUT", `/${hidden.slug}/save`, reader),
			404,
			"NOT_FOUND"
		);
		await expectError(
			await call("PUT", `/${NO_SUCH_SLUG}/save`, reader),
			404,
			"NOT_FOUND"
		);
		await expectError(
			await call("PUT", "/not-a-slug/save", reader),
			400,
			"VALIDATION_ERROR"
		);
		expect(await savesOf(mine.id)).toEqual([]);
		expect(await savesOf(hidden.id)).toEqual([]);
	});

	test("a full list is 409 SAVED_LIST_FULL", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const saved = await saveLoadout(author);
		await db.Tf2CreationSaveModel.insertMany(
			Array.from({ length: MAX_SAVES_PER_KIND }, () => ({
				creationId: new db.mongoose.Types.ObjectId(),
				kind: "loadout",
				userId: reader.id,
			}))
		);
		await expectError(
			await call("PUT", `/${saved.slug}/save`, reader),
			409,
			"SAVED_LIST_FULL"
		);
		expect(await savesOf(saved.id)).toEqual([]);
	});

	test("a banned account cannot save", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const saved = await saveLoadout(author);
		await ban(reader);
		await expectError(
			await call("PUT", `/${saved.slug}/save`, reader),
			403,
			"FORBIDDEN"
		);
	});

	test("per account rate limit: 429, another account is not held", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const other = await makeUser();
		const saved = await saveLoadout(author);
		await exhaustLimit("save", reader);
		const res = await call("PUT", `/${saved.slug}/save`, reader);
		await expectError(res, 429, "RATE_LIMITED");
		expect(res.headers.get("retry-after")).not.toBeNull();
		await saveToList(other, saved.slug);
	});
});

describe("DELETE /loadouts/:slug/save", () => {
	test("takes it off my list and answers the new count", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const other = await makeUser();
		const saved = await saveLoadout(author);
		await saveToList(reader, saved.slug);
		await saveToList(other, saved.slug);
		const body = await ok<SaveState>(
			await call("DELETE", `/${saved.slug}/save`, reader)
		);
		expect(body).toEqual({ saveCount: 1, saved: false });
		expect(saveStateSchema.parse(body)).toEqual(body);
		const rows = await savesOf(saved.id);
		// Only my row went: the other reader keeps theirs.
		expect(rows.map((row) => row.userId.toString())).toEqual([other.id]);
	});

	test("unsaving what I never saved changes nothing", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const other = await makeUser();
		const saved = await saveLoadout(author);
		await saveToList(other, saved.slug);
		expect(
			await ok<SaveState>(await call("DELETE", `/${saved.slug}/save`, reader))
		).toEqual({ saveCount: 1, saved: false });
		expect(await savesOf(saved.id)).toHaveLength(1);
	});

	test("signed out is 401 and the save stays", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const saved = await saveLoadout(author);
		await saveToList(reader, saved.slug);
		await expectError(
			await call("DELETE", `/${saved.slug}/save`),
			401,
			"UNAUTHORIZED"
		);
		expect(await savesOf(saved.id)).toHaveLength(1);
	});

	test("a private or unknown one is 404; a slug of the wrong shape is 400", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const hidden = await saveLoadout(author, { visibility: "private" });
		await expectError(
			await call("DELETE", `/${hidden.slug}/save`, reader),
			404,
			"NOT_FOUND"
		);
		await expectError(
			await call("DELETE", `/${NO_SUCH_SLUG}/save`, reader),
			404,
			"NOT_FOUND"
		);
		await expectError(
			await call("DELETE", "/not-a-slug/save", reader),
			400,
			"VALIDATION_ERROR"
		);
	});

	test("per account rate limit: 429 and the save stays", async () => {
		const author = await makeUser();
		const reader = await makeUser();
		const saved = await saveLoadout(author);
		await saveToList(reader, saved.slug);
		await exhaustLimit("save", reader);
		await expectError(
			await call("DELETE", `/${saved.slug}/save`, reader),
			429,
			"RATE_LIMITED"
		);
		expect(await savesOf(saved.id)).toHaveLength(1);
	});
});
