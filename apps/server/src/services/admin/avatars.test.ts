// update-avatars job: batches Steam accepts, and Steam's 429 (#881).
import { beforeEach, describe, expect, test } from "bun:test";

import { mongoose, ProfileModel, UserModel } from "@hype/db";
import { setupAdminDatabase } from "./admin.fixtures";
import {
	AVATAR_BATCH_GAP_MS,
	AVATAR_BATCH_SIZE,
	AVATAR_RATE_WAIT_MS,
	backfillAvatars,
	retryAfterMs,
	waitUnlessAborted,
} from "./avatars";

setupAdminDatabase();

beforeEach(async () => {
	await Promise.all([ProfileModel.deleteMany({}), UserModel.deleteMany({})]);
});

async function seedMissing(count: number) {
	const users = Array.from({ length: count }, (_, i) => {
		const steamId = String(76_561_198_100_000_000n + BigInt(i));
		return {
			_id: new mongoose.Types.ObjectId(),
			email: `${steamId}@steam.invalid`,
			name: `Player ${i}`,
			steamId,
		};
	});
	await UserModel.insertMany(users);
	await ProfileModel.insertMany(
		users.map((u) => ({ name: u.name, steamId: u.steamId, userId: u._id }))
	);
}

const avatarOf = (steamId: string) => `https://avatars.invalid/${steamId}.jpg`;

/** A Steam stub: `answer` picks the reply of each call (1-based). */
function steam(answer: (call: number) => Response | null = () => null) {
	const asked: number[] = [];
	const fetchImpl = ((url: URL) => {
		const ids = url.searchParams.get("steamids")?.split(",") ?? [];
		asked.push(ids.length);
		const players = ids.map((steamid) => ({
			avatarfull: avatarOf(steamid),
			personaname: `Persona ${steamid}`,
			steamid,
		}));
		return Promise.resolve(
			answer(asked.length) ?? Response.json({ response: { players } })
		);
	}) as unknown as typeof fetch;
	return { asked, fetchImpl };
}

const tooMany = (retryAfter?: string) =>
	new Response("", {
		headers: retryAfter ? { "retry-after": retryAfter } : {},
		status: 429,
	});

/** Records every wait instead of sleeping. */
function fakeWait() {
	const waits: number[] = [];
	const wait = (ms: number) => {
		waits.push(ms);
		return Promise.resolve(true);
	};
	return { wait, waits };
}

describe("update-avatars and Steam (#881)", () => {
	test("asks for at most 100 ids per call and fills every avatar", async () => {
		await seedMissing(250);
		const { asked, fetchImpl } = steam();
		const { wait, waits } = fakeWait();
		const result = await backfillAvatars({ apiKey: "k", fetchImpl, wait });
		expect(AVATAR_BATCH_SIZE).toBe(100);
		expect(asked).toEqual([100, 100, 50]);
		expect(waits).toEqual([AVATAR_BATCH_GAP_MS, AVATAR_BATCH_GAP_MS]);
		expect(result).toEqual({
			batches: 3,
			missingBefore: 250,
			rateLimited: false,
			updated: 250,
		});
		const user = await UserModel.findOne({
			steamId: "76561198100000007",
		}).lean();
		expect(user?.image).toBe(avatarOf("76561198100000007"));
	});

	test("replaces the name of a sign-up without Steam, and no other", async () => {
		await seedMissing(2);
		const steamId = "76561198100000000";
		const name = `Steam ${steamId}`;
		await ProfileModel.updateOne({ steamId }, { $set: { name } });
		await UserModel.updateOne({ steamId }, { $set: { name } });
		const { fetchImpl } = steam();
		await backfillAvatars({ apiKey: "k", fetchImpl, wait: fakeWait().wait });
		const namesOf = async (id: string) => {
			const [profile, user] = await Promise.all([
				ProfileModel.findOne({ steamId: id }).lean(),
				UserModel.findOne({ steamId: id }).lean(),
			]);
			return [profile?.name, user?.name];
		};
		const persona = `Persona ${steamId}`;
		expect(await namesOf(steamId)).toEqual([persona, persona]);
		expect(await namesOf("76561198100000001")).toEqual([
			"Player 1",
			"Player 1",
		]);
	});

	test("waits out a short 429 and tries the batch again", async () => {
		await seedMissing(40);
		const firstLimited = (call: number) => (call === 1 ? tooMany("5") : null);
		const { asked, fetchImpl } = steam(firstLimited);
		const { wait, waits } = fakeWait();
		const result = await backfillAvatars({ apiKey: "k", fetchImpl, wait });
		expect(asked).toEqual([40, 40]);
		expect(waits).toEqual([5000]);
		expect(result.rateLimited).toBe(false);
		expect(result.updated).toBe(40);
	});

	test("stops cleanly when Steam keeps answering 429", async () => {
		await seedMissing(150);
		const { asked, fetchImpl } = steam(() => tooMany());
		const { wait, waits } = fakeWait();
		const logs: string[] = [];
		const result = await backfillAvatars({
			apiKey: "k",
			fetchImpl,
			log: (message) => logs.push(message),
			wait,
		});
		expect(asked).toEqual([100, 100, 100]);
		expect(waits).toEqual([AVATAR_RATE_WAIT_MS, AVATAR_RATE_WAIT_MS]);
		expect(result).toEqual({
			batches: 1,
			missingBefore: 150,
			rateLimited: true,
			updated: 0,
		});
		expect(logs.filter((m) => m.includes("429"))).toHaveLength(3);
	});

	test("a long Retry-After stops the run without waiting", async () => {
		await seedMissing(30);
		const { asked, fetchImpl } = steam(() => tooMany("3600"));
		const { wait, waits } = fakeWait();
		const result = await backfillAvatars({ apiKey: "k", fetchImpl, wait });
		expect(asked).toEqual([30]);
		expect(waits).toEqual([]);
		expect(result.rateLimited).toBe(true);
	});

	test("keeps what earlier batches wrote when a later one is limited", async () => {
		await seedMissing(150);
		const { fetchImpl } = steam((call) => (call >= 2 ? tooMany() : null));
		const { wait } = fakeWait();
		const result = await backfillAvatars({ apiKey: "k", fetchImpl, wait });
		expect(result.updated).toBe(100);
		expect(result.rateLimited).toBe(true);
		expect(await ProfileModel.countDocuments({ avatar: "" })).toBe(50);
	});

	test("other Steam errors still fail the run", async () => {
		await seedMissing(10);
		const { fetchImpl } = steam(() => new Response("", { status: 500 }));
		const { wait } = fakeWait();
		const run = backfillAvatars({ apiKey: "k", fetchImpl, wait });
		await expect(run).rejects.toThrow("Steam API responded 500");
	});
});

describe("Retry-After and the abortable wait", () => {
	test("reads seconds and HTTP dates, and ignores junk", () => {
		const now = Date.parse("2026-12-19T12:00:00Z");
		expect(retryAfterMs("7", now)).toBe(7000);
		expect(retryAfterMs("Sat, 19 Dec 2026 12:00:30 GMT", now)).toBe(30_000);
		expect(retryAfterMs("Sat, 19 Dec 2026 11:00:00 GMT", now)).toBe(0);
		expect(retryAfterMs("soon", now)).toBeNull();
		expect(retryAfterMs(null, now)).toBeNull();
	});

	test("the wait ends early when the job is aborted", async () => {
		const controller = new AbortController();
		const waiting = waitUnlessAborted(60_000, controller.signal);
		controller.abort();
		expect(await waiting).toBe(false);
		expect(await waitUnlessAborted(60_000, controller.signal)).toBe(false);
		expect(await waitUnlessAborted(1)).toBe(true);
	});
});
