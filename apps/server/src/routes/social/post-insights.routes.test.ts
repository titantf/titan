// Who reads a post's Insights over HTTP (#790, #1528): its author and staff
// (mods and up) read the numbers, the author alone reads who did what.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	makePost,
	removeContent as remove,
} from "../../testing/staff-content-fixtures";
import {
	call,
	codeOf,
	getJson,
	setUpCast,
	type TestUser,
	tearDown,
} from "../../testing/staff-content-harness";

let admin: TestUser;
let alice: TestUser;
let bob: TestUser;
let mod: TestUser;

beforeAll(async () => {
	({ admin, alice, bob, mod } = await setUpCast());
}, 60_000);

afterAll(tearDown, 60_000);

const statuses = (path: string) =>
	Promise.all(
		[null, bob, alice, mod, admin].map(
			async (user) => (await call("GET", path, user)).status
		)
	);

const insightsOf = async (postId: string, user: TestUser) =>
	(
		await getJson<{ insights: string | null }>(
			`/api/social/posts/${postId}`,
			user
		)
	).insights;

describe("a post's Insights", () => {
	test("numbers: signed out 401, player 403, author, mod and admin 200", async () => {
		const path = `/api/social/posts/${await makePost(alice)}/insights`;
		expect(await statuses(path)).toEqual([401, 403, 200, 200, 200]);
		expect(await codeOf(await call("GET", path, bob))).toBe("FORBIDDEN");
	});

	test("who did what: the author alone, staff get 403", async () => {
		const path = `/api/social/posts/${await makePost(alice)}/activity`;
		expect(await statuses(path)).toEqual([401, 403, 200, 403, 403]);
	});

	test("the post says as whom the viewer reads them; a removed post has none", async () => {
		const postId = await makePost(alice);
		expect(await insightsOf(postId, alice)).toBe("author");
		expect(await insightsOf(postId, mod)).toBe("staff");
		expect(await insightsOf(postId, bob)).toBeNull();
		expect((await remove(mod, "post", postId)).status).toBe(200);
		expect(await insightsOf(postId, mod)).toBeNull();
		expect(await insightsOf(postId, alice)).toBeNull();
	});
});
