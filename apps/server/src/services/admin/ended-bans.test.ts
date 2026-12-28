// Clearing the ban copy on a user once a timed ban has ended (#3647).
import { afterAll, beforeAll, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { BanModel, mongoose, UserModel } = await import("@hype/db");
const { clearEndedBans } = await import("./ended-bans");

const HOUR = 3_600_000;
const NOW = new Date("2026-12-28T12:00:00Z");
const PAST = new Date(NOW.getTime() - HOUR);
const FUTURE = new Date(NOW.getTime() + HOUR);

beforeAll(async () => {
	await resetTestDatabase();
	await BanModel.init();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

let seq = 0;
async function bannedUser(fields: {
	banExpires?: Date | null;
	movedAt?: Date;
}) {
	seq += 1;
	const steamId = String(76_561_198_364_700_000n + BigInt(seq));
	const user = await UserModel.create({
		banned: true,
		banReason: "Aimbot",
		email: `${steamId}@steam.invalid`,
		name: `banned-${seq}`,
		steamId,
		...fields,
	});
	return { id: user._id, steamId };
}

const read = (id: unknown) => UserModel.findById(id).lean();

test("only a copy whose end has passed is cleared", async () => {
	const ended = await bannedUser({ banExpires: PAST });
	const running = await bannedUser({ banExpires: FUTURE });
	const permanent = await bannedUser({ banExpires: null });
	const noEnd = await bannedUser({});
	const moved = await bannedUser({ banExpires: PAST, movedAt: PAST });

	expect(await clearEndedBans(NOW)).toBe(1);
	expect(await read(ended.id)).toMatchObject({
		banExpires: null,
		banned: false,
		banReason: null,
	});
	for (const { id } of [running, permanent, noEnd, moved]) {
		// biome-ignore lint/performance/noAwaitInLoops: one read at a time
		expect((await read(id))?.banned).toBe(true);
	}
	expect(await clearEndedBans(NOW)).toBe(0);
});

test("another ban that still runs is put on the user", async () => {
	const player = await bannedUser({ banExpires: PAST });
	await BanModel.create({
		expiresAt: FUTURE,
		permanent: false,
		reason: "Wallhack",
		steamId: player.steamId,
	});
	expect(await clearEndedBans(NOW)).toBe(0);
	expect(await read(player.id)).toMatchObject({
		banExpires: FUTURE,
		banned: true,
		banReason: "Wallhack",
	});
});
