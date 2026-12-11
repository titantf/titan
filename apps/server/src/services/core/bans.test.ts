// Site bans stored only on the user document (Better Auth admin plugin /
// imported legacy bans: User.banned + banExpires, no Ban row) must reach the
// game `bans` section and the home ban banner exactly like a Ban row would.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const DB_URL = SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const { BanModel, mongoose, UserModel } = await import("@hype/db");
const { createApp } = await import("../../app");
const { getActiveBan } = await import("./bans");
const { loadBans } = await import("../game/server-admin/bans");

const app = createApp();
const HOUR = 3600 * 1000;

let seq = 0;
async function userWith(fields: Record<string, unknown>) {
	seq += 1;
	const steamId = String(76_561_198_400_000_000n + BigInt(seq));
	const now = new Date();
	await UserModel.collection.insertOne({
		createdAt: now,
		email: `${steamId}@steam.invalid`,
		emailVerified: false,
		name: `ban-${seq}`,
		steamId,
		updatedAt: now,
		...fields,
	});
	return steamId;
}

const banner = async (steamId: string) => {
	const res = await app.request(`/api/core/bans/status?steamId=${steamId}`);
	expect(res.status).toBe(200);
	return (await res.json()) as {
		ban: {
			expiresAt: string | null;
			permanent: boolean;
			reason: string | null;
		} | null;
		banned: boolean;
	};
};

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all([UserModel.init(), BanModel.init()]);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("User-only site bans", () => {
	test("banned without banExpires → permanent in the game section and the banner", async () => {
		const steamId = await userWith({ banned: true, banReason: "cheating" });
		expect(await BanModel.countDocuments({ steamId })).toBe(0);
		const section = await loadBans(steamId);
		expect(section.banned).toBe(true);
		expect(section.active?.permanent).toBe(true);
		expect(section.active?.expiresAt).toBeNull();
		expect(section.active?.reason).toBe("cheating");
		const view = await banner(steamId);
		expect(view.banned).toBe(true);
		expect(view.ban?.permanent).toBe(true);
		expect(view.ban?.expiresAt).toBeNull();
		// Anonymous viewer: the reason stays private.
		expect(view.ban?.reason).toBeNull();
	});

	test("banExpires in the future → temporary ban ending at banExpires", async () => {
		const banExpires = new Date(Date.now() + 5 * HOUR);
		banExpires.setMilliseconds(0);
		const steamId = await userWith({ banExpires, banned: true });
		const ban = await getActiveBan(steamId);
		expect(ban?.permanent).toBe(false);
		expect(ban?.expiresAt?.getTime()).toBe(banExpires.getTime());
		const section = await loadBans(steamId);
		expect(section.banned).toBe(true);
		expect(section.active?.permanent).toBe(false);
		expect(section.active?.expiresAt).toBe(
			Math.floor(banExpires.getTime() / 1000)
		);
		const view = await banner(steamId);
		expect(view.banned).toBe(true);
		expect(view.ban?.permanent).toBe(false);
		expect(new Date(view.ban?.expiresAt as string).getTime()).toBe(
			banExpires.getTime()
		);
	});

	test("banExpires in the past (or banned=false) → not banned", async () => {
		for (const fields of [
			{ banExpires: new Date(Date.now() - HOUR), banned: true },
			{ banned: false },
			{},
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential cases
			const steamId = await userWith(fields);
			expect(await loadBans(steamId)).toEqual({ active: null, banned: false });
			expect(await banner(steamId)).toEqual({ ban: null, banned: false });
		}
	});

	test("an expiry is evaluated against `now` (the ban ends on time)", async () => {
		const banExpires = new Date(Date.now() + HOUR);
		const steamId = await userWith({ banExpires, banned: true });
		expect((await loadBans(steamId)).banned).toBe(true);
		const later = new Date(banExpires.getTime() + 1000);
		expect(await loadBans(steamId, later)).toEqual({
			active: null,
			banned: false,
		});
	});
});
