// Players behind one address (a family, a school, a mobile network) each have
// their own share of the read limits; signed-out readers share the address's.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	callApi,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "./guilds-test-kit";

const { memoryRateLimits } = await import("../lib/http");

registerGuildTestDb();

beforeEach(() => {
	memoryRateLimits.clear();
});

const READS = [
	"/api/core/search?q=scout",
	"/api/core/search/users?q=scout",
	"/api/social/mention-search?q=scout",
	"/api/farm/world",
	"/api/farm/raids",
	"/api/climb/leaderboard",
];

/** How many requests are left after asking `path` once more as `user`. */
async function left(path: string, user: TestUser | null) {
	const res = await callApi("GET", path, user);
	expect(res.headers.get("x-ratelimit-limit")).not.toBeNull();
	return Number(res.headers.get("x-ratelimit-remaining"));
}

describe("one address, many players", () => {
	for (const path of READS) {
		test(`${path} counts each player alone`, async () => {
			const [first, second] = [await makeUser(), await makeUser()];
			const full = await left(path, first);
			expect(await left(path, first)).toBe(full - 1);
			expect(await left(path, second)).toBe(full);
		});
	}

	test("signed-out readers share the limit of their address", async () => {
		const [path = ""] = READS;
		const full = await left(path, null);
		expect(await left(path, null)).toBe(full - 1);
	});
});
