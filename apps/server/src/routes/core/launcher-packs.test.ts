// The launcher's pack report (PUT /api/core/launcher-packs, #1442) through the
// real app and Better Auth sessions: it needs a session, belongs to that
// session's player whatever the body says, keeps keys and versions only, is
// limited in size, and the last report wins.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { clearTestDatabase, resetTestDatabase } from "../../testing/db";
import { sessionUserFactory } from "../../testing/session-users";
import { loadTestApp } from "../../testing/test-app";

const { app, authEnv } = await loadTestApp();
const { LauncherPacksModel, mongoose } = await import("@hype/db");
const { MAX_REPORTED_PACKS } = await import("./launcher-packs");

const PATH = "/api/core/launcher-packs";
const makeUser = sessionUserFactory(authEnv, {
	steamIdBase: 76_561_198_442_000_000n,
});

const MAPS = { key: "titan-maps", version: "2026.12.20-0a1b2c3d" };
const SOUNDS = { key: "sounds", version: "2026.12.01-ffffffff" };

const put = (cookie: string | null, body: unknown, origin = authEnv.origin) =>
	app.request(PATH, {
		body: JSON.stringify(body),
		headers: {
			"content-type": "application/json",
			origin,
			...(cookie ? { cookie } : {}),
		},
		method: "PUT",
	});

/** The stored report, typed as plain values so `toEqual` takes plain packs. */
const storedOf = (userId: string) =>
	LauncherPacksModel.findOne({ userId }).lean<{
		packs: { key: string; version: string }[];
		reportedAt: Date;
	}>();

const codeOf = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("PUT /api/core/launcher-packs", () => {
	test("signed out is 401 and stores nothing", async () => {
		const res = await put(null, { packs: [MAPS] });
		expect(res.status).toBe(401);
		expect(await LauncherPacksModel.countDocuments({})).toBe(0);
	});

	test("another website can't send one with the player's cookie", async () => {
		const user = await makeUser("user");
		const res = await put(
			user.cookie,
			{ packs: [MAPS] },
			"https://evil.example"
		);
		expect(res.status).toBe(403);
		expect(await storedOf(user.id)).toBeNull();
	});

	test("stores keys, versions and the time the API got it", async () => {
		const user = await makeUser("user");
		const before = Date.now();
		const res = await put(user.cookie, { packs: [MAPS, SOUNDS] });
		expect(res.status).toBe(200);
		const body = (await res.json()) as { packs: unknown; reportedAt: string };
		expect(body.packs).toEqual([MAPS, SOUNDS]);

		const stored = await storedOf(user.id);
		expect(stored?.packs).toEqual([MAPS, SOUNDS]);
		expect(stored?.reportedAt.toISOString()).toBe(body.reportedAt);
		expect(stored?.reportedAt.getTime()).toBeGreaterThanOrEqual(before);
		expect(stored?.reportedAt.getTime()).toBeLessThanOrEqual(Date.now());
	});

	test("the last report replaces the one before", async () => {
		const user = await makeUser("user");
		await put(user.cookie, { packs: [MAPS, SOUNDS] });
		const newer = { ...MAPS, version: "2026.12.23-99999999" };
		expect((await put(user.cookie, { packs: [newer] })).status).toBe(200);
		expect((await storedOf(user.id))?.packs).toEqual([newer]);

		// Every pack turned off or removed.
		expect((await put(user.cookie, { packs: [] })).status).toBe(200);
		expect((await storedOf(user.id))?.packs).toEqual([]);
		expect(await LauncherPacksModel.countDocuments({ userId: user.id })).toBe(
			1
		);
	});

	test("a report never reaches another player", async () => {
		const [player, other] = [await makeUser("user"), await makeUser("user")];
		await put(other.cookie, { packs: [SOUNDS] });

		// Naming someone else is refused, on the report and on a pack.
		const named = [
			{ packs: [MAPS], userId: other.id },
			{ packs: [MAPS], steamId: other.steamId },
			{ packs: [{ ...MAPS, userId: other.id }] },
		];
		for (const body of named) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other, so a write would show below
			const res = await put(player.cookie, body);
			expect(res.status).toBe(400);
		}
		expect(await storedOf(player.id)).toBeNull();

		expect((await put(player.cookie, { packs: [MAPS] })).status).toBe(200);
		expect((await storedOf(player.id))?.packs).toEqual([MAPS]);
		expect((await storedOf(other.id))?.packs).toEqual([SOUNDS]);
	});

	test("refuses paths, file lists and anything that is not a key and version", async () => {
		const user = await makeUser("user");
		const bad: unknown[] = [
			{},
			{ packs: "titan-maps" },
			{ packs: ["titan-maps"] },
			{ packs: [{ key: "titan-maps" }] },
			{ packs: [{ ...MAPS, path: "C:/Steam" }] },
			{ packs: [{ ...MAPS, files: [] }] },
			{ packs: [{ ...MAPS, key: "../cfg" }] },
			{ packs: [{ ...MAPS, key: "Titan Maps" }] },
			{ packs: [{ ...MAPS, key: "a".repeat(49) }] },
			{ packs: [{ ...MAPS, version: "" }] },
			{ packs: [{ ...MAPS, version: "C:\\Steam" }] },
			{ packs: [{ ...MAPS, version: "1".repeat(41) }] },
			{ packs: [{ ...MAPS, version: { $gt: "" } }] },
			{ packs: [MAPS, { ...MAPS, version: "2" }] },
		];
		const answers = await Promise.all(bad.map((b) => put(user.cookie, b)));
		expect(answers.map((res) => res.status)).toEqual(bad.map(() => 400));
		expect(await storedOf(user.id)).toBeNull();
	});

	test("takes a full report of the longest names, and not one pack more", async () => {
		const user = await makeUser("user");
		const full = Array.from({ length: MAX_REPORTED_PACKS }, (_, i) => ({
			key: `${"k".repeat(45)}${String(i).padStart(3, "0")}`,
			version: "v".repeat(40),
		}));
		expect((await put(user.cookie, { packs: full })).status).toBe(200);
		const more = [...full, MAPS];
		expect((await put(user.cookie, { packs: more })).status).toBe(400);
		expect((await storedOf(user.id))?.packs).toHaveLength(MAX_REPORTED_PACKS);
	});

	test("a body over the size limit is 413", async () => {
		const user = await makeUser("user");
		const res = await put(user.cookie, { packs: [], pad: "x".repeat(20_000) });
		expect(res.status).toBe(413);
		expect(await codeOf(res)).toBe("PAYLOAD_TOO_LARGE");
		expect(await storedOf(user.id)).toBeNull();
	});

	test("stops at 30 reports in 10 minutes", async () => {
		const user = await makeUser("user");
		const answers: number[] = [];
		for (let i = 0; i < 31; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the limit counts calls in order
			answers.push((await put(user.cookie, { packs: [MAPS] })).status);
		}
		expect(answers.slice(0, 30)).toEqual(Array.from({ length: 30 }, () => 200));
		expect(answers.at(-1)).toBe(429);
	});
});
