// The one Steam module: what it asks Steam (and how rarely), the cache per
// SteamID64 with its scopes, shared calls, the call budget, the older read
// kept for when Steam cannot be asked, and how every Steam failure becomes a
// Tf2SteamError with a fixed message that never names the key.
import { beforeEach, describe, expect, test } from "bun:test";

import { isTf2SteamError, type Tf2SteamError } from "./errors";
import {
	MIN_PRIVATE_REFRESH_MS,
	MIN_REFRESH_MS,
	STALE_LIMIT_MS,
	STEAM_READ_TTL_MS,
	type SteamReader,
} from "./reader";
import {
	createFakeSteam,
	type FakeReaderOptions,
	fakeSteamReader,
	steamItem,
	TEST_STEAM_KEY,
} from "./testing/fake-steam";
import { PLAYER_ITEMS_PATH, RESOLVE_VANITY_PATH } from "./web-api";

const PLAYER = "76561198000000101";
const OTHER = "76561198000000102";

const steam = createFakeSteam();
let now = 1_800_000_000_000;
const time = {
	advance: (ms: number) => {
		now += ms;
	},
	now: () => now,
};

const equippedHat = steamItem({
	defindex: 378,
	equipped: [["soldier", "head"]],
	id: 11,
});
const looseBat = steamItem({ defindex: 0, id: 12 });

function reader(options: FakeReaderOptions = {}): SteamReader {
	return fakeSteamReader(steam, { now: time.now, ...options });
}

/** The Tf2SteamError a read fails with. */
async function failure(read: Promise<unknown>): Promise<Tf2SteamError> {
	try {
		await read;
	} catch (error) {
		if (isTf2SteamError(error)) {
			return error;
		}
		throw error;
	}
	throw new Error("the read did not fail");
}

beforeEach(() => {
	steam.reset();
	steam.setBackpack(PLAYER, [equippedHat, looseBat]);
});

describe("reading a backpack", () => {
	test("asks GetPlayerItems once, with the key, and keeps every item", async () => {
		const read = await reader().playerItems(PLAYER);
		expect(read).toEqual({
			fetchedAt: new Date(now),
			items: [
				expect.objectContaining({ defindex: 378, id: 11 }),
				expect.objectContaining({ defindex: 0, id: 12 }),
			],
			private: false,
			stale: false,
			totalItems: 2,
		});
		expect(steam.calls).toEqual([
			{ params: { steamid: PLAYER }, path: PLAYER_ITEMS_PATH },
		]);
		expect(steam.keysSeen).toEqual([TEST_STEAM_KEY]);
	});

	test("answers from its copy for ten minutes, then asks again", async () => {
		const steamReader = reader();
		await steamReader.playerItems(PLAYER);
		time.advance(STEAM_READ_TTL_MS - 1);
		await steamReader.playerItems(PLAYER);
		expect(steam.calls).toHaveLength(1);
		time.advance(1);
		await steamReader.playerItems(PLAYER);
		expect(steam.calls).toHaveLength(2);
	});

	test("a refresh asks again, but not within a minute of the last read", async () => {
		const steamReader = reader();
		await steamReader.playerItems(PLAYER);
		time.advance(MIN_REFRESH_MS - 1);
		await steamReader.playerItems(PLAYER, { refresh: true });
		expect(steam.calls).toHaveLength(1);
		time.advance(1);
		const read = await steamReader.playerItems(PLAYER, { refresh: true });
		expect(steam.calls).toHaveLength(2);
		expect(read.fetchedAt).toEqual(new Date(now));
	});

	test("the equipped scope keeps only equipped items; the whole backpack serves both", async () => {
		const steamReader = reader();
		const equipped = await steamReader.playerItems(PLAYER, {
			scope: "equipped",
		});
		expect(equipped.items.map((item) => item.id)).toEqual([11]);
		expect(equipped.totalItems).toBe(2);
		// The kept copy cannot answer for the whole backpack: Steam is asked.
		const all = await steamReader.playerItems(PLAYER, { scope: "all" });
		expect(all.items.map((item) => item.id)).toEqual([11, 12]);
		expect(steam.calls).toHaveLength(2);
		// From now on the whole backpack answers the equipped read too.
		await steamReader.playerItems(PLAYER, { scope: "equipped" });
		expect(steam.calls).toHaveLength(2);
	});

	test("reads of one player at the same time share one call", async () => {
		const steamReader = reader();
		const reads = await Promise.all([
			steamReader.playerItems(PLAYER),
			steamReader.playerItems(PLAYER, { scope: "equipped" }),
			steamReader.playerItems(PLAYER),
		]);
		expect(steam.calls).toHaveLength(1);
		expect(reads.every((read) => read.totalItems === 2)).toBe(true);
	});

	test("items Steam sends that do not parse are counted, not kept", async () => {
		steam.setBackpack(OTHER, [equippedHat, { defindex: "hat", id: 13 }]);
		const read = await reader().playerItems(OTHER);
		expect(read.items).toHaveLength(1);
		expect(read.totalItems).toBe(2);
	});

	test("a private backpack is an answer, kept like any other", async () => {
		steam.setPrivate(OTHER);
		const steamReader = reader();
		const read = await steamReader.playerItems(OTHER);
		expect(read).toMatchObject({ items: [], private: true, totalItems: 0 });
		await steamReader.playerItems(OTHER, { scope: "equipped" });
		expect(steam.calls).toHaveLength(1);
	});

	test("a refresh sees a backpack its owner has just made public", async () => {
		steam.setPrivate(OTHER);
		const steamReader = reader();
		await steamReader.playerItems(OTHER, { refresh: true });
		steam.setBackpack(OTHER, [equippedHat]);
		time.advance(MIN_PRIVATE_REFRESH_MS - 1);
		const early = await steamReader.playerItems(OTHER, { refresh: true });
		expect(early.private).toBe(true);
		expect(steam.calls).toHaveLength(1);
		time.advance(1);
		// Without a refresh the kept answer still stands.
		expect((await steamReader.playerItems(OTHER)).private).toBe(true);
		const read = await steamReader.playerItems(OTHER, { refresh: true });
		expect(read.private).toBe(false);
		expect(read.items).toHaveLength(1);
		expect(steam.calls).toHaveLength(2);
	});

	test("an id no Steam account has is unknown_player (404), and is kept too", async () => {
		const steamReader = reader();
		const error = await failure(steamReader.playerItems(OTHER));
		expect(error.failure).toBe("unknown_player");
		expect(error.status).toBe(404);
		expect(error.code).toBe("NOT_FOUND");
		await failure(steamReader.playerItems(OTHER));
		expect(steam.calls).toHaveLength(1);
	});
});

describe("when Steam cannot be asked", () => {
	test("an older read of the player is answered, marked stale, for up to an hour", async () => {
		const steamReader = reader();
		await steamReader.playerItems(PLAYER);
		time.advance(STEAM_READ_TTL_MS);
		steam.failNext({ status: 500 });
		const stale = await steamReader.playerItems(PLAYER);
		expect(stale.stale).toBe(true);
		expect(stale.items).toHaveLength(2);
		time.advance(STALE_LIMIT_MS);
		steam.failNext({ status: 500 });
		expect((await failure(steamReader.playerItems(PLAYER))).failure).toBe(
			"unavailable"
		);
	});

	test("Steam down is unavailable (502) with a time to try again", async () => {
		steam.failNext({ status: 503 });
		const error = await failure(reader().playerItems(PLAYER));
		expect(error.failure).toBe("unavailable");
		expect(error.status).toBe(502);
		expect(error.code).toBe("STEAM_UNAVAILABLE");
		expect(error.retryAt?.getTime()).toBeGreaterThan(now);
	});

	test("an undocumented status is unavailable, not an empty backpack", async () => {
		steam.failNext({ body: { result: { status: 2 } }, status: 200 });
		expect((await failure(reader().playerItems(PLAYER))).failure).toBe(
			"unavailable"
		);
	});

	test("Steam's 429 is rate_limited with its Retry-After, and Steam is left alone until then", async () => {
		const steamReader = reader();
		steam.failNext({ headers: { "retry-after": "120" }, status: 429 });
		const error = await failure(steamReader.playerItems(PLAYER));
		expect(error.failure).toBe("rate_limited");
		expect(error.status).toBe(503);
		expect(error.retryAt?.getTime()).toBe(now + 120_000);
		expect(error.retryAfterSeconds).toBeGreaterThan(0);
		await failure(steamReader.playerItems(OTHER));
		expect(steam.calls).toHaveLength(1);
		time.advance(120_000);
		await steamReader.playerItems(PLAYER);
		expect(steam.calls).toHaveLength(2);
	});

	test("a refused key is not_configured (503)", async () => {
		steam.failNext({ status: 403 });
		const error = await failure(reader().playerItems(PLAYER));
		expect(error.failure).toBe("not_configured");
		expect(error.code).toBe("STEAM_NOT_CONFIGURED");
	});

	test("without a key nothing is asked and no budget is spent", async () => {
		const steamReader = reader({ key: undefined });
		expect(steamReader.configured()).toBe(false);
		const error = await failure(steamReader.playerItems(PLAYER));
		expect(error.failure).toBe("not_configured");
		expect(error.status).toBe(503);
		expect(steam.calls).toHaveLength(0);
	});

	test("an empty budget refuses before Steam is asked", async () => {
		const steamReader = reader({ perMinute: 1 });
		await steamReader.playerItems(PLAYER);
		const error = await failure(steamReader.playerItems(OTHER));
		expect(error.failure).toBe("rate_limited");
		expect(error.code).toBe("STEAM_RATE_LIMITED");
		expect(steam.calls).toHaveLength(1);
		// Kept reads cost nothing.
		await steamReader.playerItems(PLAYER);
		expect(steam.calls).toHaveLength(1);
	});

	test("no failure names the key, the URL or the fetch error", async () => {
		const steamReader = reader();
		const errors: Tf2SteamError[] = [];
		for (const answer of [
			"network",
			{ status: 500 },
			{ body: "<html>key</html>", status: 502 },
			{ status: 403 },
		] as const) {
			steam.failNext(answer);
			// biome-ignore lint/performance/noAwaitInLoops: one failure at a time
			errors.push(await failure(steamReader.playerItems(OTHER)));
		}
		for (const error of errors) {
			const text = JSON.stringify({
				details: error.details,
				message: error.message,
				stack: error.stack,
			});
			expect(text).not.toContain(TEST_STEAM_KEY);
			expect(text).not.toContain("steampowered");
			expect(error.cause).toBeUndefined();
		}
	});
});

describe("resolving a custom profile name", () => {
	test("answers the SteamID64, case-insensitively, from one call", async () => {
		steam.setVanity("Gaben", PLAYER);
		const steamReader = reader();
		expect(await steamReader.resolveVanity("gaben")).toBe(PLAYER);
		expect(await steamReader.resolveVanity("GABEN")).toBe(PLAYER);
		expect(steam.calls).toEqual([
			{
				params: { url_type: "1", vanityurl: "gaben" },
				path: RESOLVE_VANITY_PATH,
			},
		]);
	});

	test("a name nobody has is null, and is kept", async () => {
		const steamReader = reader();
		expect(await steamReader.resolveVanity("nobody_here")).toBeNull();
		expect(await steamReader.resolveVanity("nobody_here")).toBeNull();
		expect(steam.calls).toHaveLength(1);
	});

	test("an answer that is not a SteamID64 is unavailable", async () => {
		steam.failNext({
			body: { response: { steamid: "123", success: 1 } },
			status: 200,
		});
		expect((await failure(reader().resolveVanity("odd"))).failure).toBe(
			"unavailable"
		);
	});

	test("an older answer is kept for when Steam cannot be asked", async () => {
		steam.setVanity("kept", PLAYER);
		const steamReader = reader();
		await steamReader.resolveVanity("kept");
		time.advance(STEAM_READ_TTL_MS);
		steam.failNext({ status: 500 });
		expect(await steamReader.resolveVanity("kept")).toBe(PLAYER);
	});
});
