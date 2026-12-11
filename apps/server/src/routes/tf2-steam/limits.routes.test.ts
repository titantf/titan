// The rate limits of the Steam reads (./limits.ts): per account when signed
// in, tighter per address when signed out, one budget across the routes that
// may ask Steam, and the status read on a light limit of its own.
import { describe, test } from "bun:test";

import {
	ACCOUNT_READS,
	errorOf,
	expect,
	GUEST_READS,
	get,
	makeUser,
	ok,
	registerSteamSuite,
	STATUS_READS_PER_MINUTE,
	STRANGER,
	steam,
} from "./testing/kit";

registerSteamSuite();

async function expectLimited(res: Response): Promise<void> {
	expect(res.status).toBe(429);
	expect((await errorOf(res)).code).toBe("RATE_LIMITED");
	expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
}

describe("signed out: per address", () => {
	test(`${GUEST_READS.perMinute} reads a minute, shared by the lookup and equipped reads`, async () => {
		steam.setBackpack(STRANGER, []);
		const ip = "198.51.100.7";
		const half = Math.floor(GUEST_READS.perMinute / 2);
		for (let i = 0; i < GUEST_READS.perMinute; i += 1) {
			const path =
				i < half
					? `/players/resolve?q=${STRANGER}`
					: `/players/${STRANGER}/equipped`;
			// biome-ignore lint/performance/noAwaitInLoops: the limit counts in order
			await ok(await get(path, { ip }));
		}
		await expectLimited(await get(`/players/${STRANGER}/equipped`, { ip }));
		await expectLimited(await get(`/players/resolve?q=${STRANGER}`, { ip }));
		// Another address has its own count.
		await ok(
			await get(`/players/resolve?q=${STRANGER}`, { ip: "198.51.100.8" })
		);
	});

	test("an IPv6 address counts per /64, so rotating within it gains nothing", async () => {
		for (let i = 0; i < GUEST_READS.perMinute; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the limit counts in order
			await ok(
				await get(`/players/resolve?q=${STRANGER}`, {
					ip: `2001:db8:1:2::${(i + 1).toString(16)}`,
				})
			);
		}
		await expectLimited(
			await get(`/players/resolve?q=${STRANGER}`, { ip: "2001:db8:1:2::ffff" })
		);
	});

	test("a bad request still counts, so probing costs the same", async () => {
		const ip = "198.51.100.9";
		for (let i = 0; i < GUEST_READS.perMinute; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the limit counts in order
			expect((await get("/players/not-an-id/equipped", { ip })).status).toBe(
				400
			);
		}
		await expectLimited(await get("/players/not-an-id/equipped", { ip }));
	});
});

describe("signed in: per account", () => {
	test(`${ACCOUNT_READS.perMinute} reads a minute, apart from the address's signed-out count`, async () => {
		const ip = "198.51.100.20";
		const user = await makeUser();
		steam.setBackpack(user.steamId, []);
		steam.setBackpack(STRANGER, []);
		// The address has spent its signed-out reads.
		for (let i = 0; i < GUEST_READS.perMinute; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the limit counts in order
			await ok(await get(`/players/resolve?q=${STRANGER}`, { ip }));
		}
		await expectLimited(await get(`/players/resolve?q=${STRANGER}`, { ip }));
		const paths = [
			`/players/resolve?q=${STRANGER}`,
			`/players/${STRANGER}/equipped`,
			"/me/equipped",
		];
		for (let i = 0; i < ACCOUNT_READS.perMinute; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the limit counts in order
			await ok(
				await get(paths[i % paths.length] ?? "/me/equipped", { ip, user })
			);
		}
		await expectLimited(await get("/me/equipped", { ip, user }));
		// The limit follows the account, not the address.
		await expectLimited(
			await get(`/players/${STRANGER}/equipped`, { ip: "198.51.100.21", user })
		);
		const other = await makeUser();
		await ok(await get(`/players/resolve?q=${STRANGER}`, { ip, user: other }));
	});
});

describe("GET /status", () => {
	test(`${STATUS_READS_PER_MINUTE} a minute per caller, without spending the read budget`, async () => {
		const ip = "198.51.100.30";
		for (let i = 0; i < STATUS_READS_PER_MINUTE; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the limit counts in order
			await ok(await get("/status", { ip }));
		}
		await expectLimited(await get("/status", { ip }));
		await ok(await get(`/players/resolve?q=${STRANGER}`, { ip }));
	});
});
