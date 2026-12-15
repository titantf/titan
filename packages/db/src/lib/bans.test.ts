// Active ban rows and the sign-in mirror, against a real replica set (own database).
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import { createDb, mongoose } from "../index";
import { UserModel } from "../models/auth.model";
import { BanModel } from "../models/core";
import { testDatabaseUrl } from "../testing";
import {
	activeBanFilter,
	longestActiveBan,
	mirrorSteamBan,
	raiseUserBan,
	userMirrorBanned,
} from "./bans";

const DATABASE_URL = testDatabaseUrl(
	"db_bans",
	process.env.DB_TEST_DATABASE_URL
);
const STEAM_ID = "76561198000000042";
const NOW = new Date("2026-12-06T12:00:00Z");
const at = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);

const dropTestDb = async () => {
	const { name } = mongoose.connection;
	if (!name.startsWith("hype_test")) {
		throw new Error(`Refusing to drop non-test database ${name}`);
	}
	await mongoose.connection.dropDatabase();
};

const banRow = (fields: Record<string, unknown> = {}) =>
	BanModel.create({ reason: "Cheating", steamId: STEAM_ID, ...fields });

/** A stored user; returns its id (the schema types `_id` as nullable). */
const makeUser = async (
	fields: Record<string, unknown> = {}
): Promise<mongoose.Types.ObjectId> => {
	const user = await UserModel.create({
		email: `${STEAM_ID}@steam.invalid`,
		name: "Player",
		steamId: STEAM_ID,
		...fields,
	});
	if (!user._id) {
		throw new Error("the user was stored without an id");
	}
	return user._id;
};

beforeAll(async () => {
	await createDb({ DATABASE_URL, NODE_ENV: "test" });
}, 60_000);
beforeEach(async () => {
	await Promise.all([BanModel.deleteMany({}), UserModel.deleteMany({})]);
});
afterAll(async () => {
	await dropTestDb();
	await mongoose.disconnect();
}, 60_000);

describe("active ban rows", () => {
	test("permanent or not yet expired, and not revoked", async () => {
		await banRow({ expiresAt: at(-1), lengthSeconds: 3600 });
		await banRow({ permanent: true, revokedAt: at(-2) });
		expect(await longestActiveBan(STEAM_ID, NOW)).toBeNull();
		const timed = await banRow({ expiresAt: at(2), lengthSeconds: 3600 });
		expect(String((await longestActiveBan(STEAM_ID, NOW))?._id)).toBe(
			String(timed._id)
		);
		// One second after its expiry the row is over.
		expect(await longestActiveBan(STEAM_ID, at(3))).toBeNull();
		const permanent = await banRow({ permanent: true });
		expect(String((await longestActiveBan(STEAM_ID, NOW))?._id)).toBe(
			String(permanent._id)
		);
		expect(
			await BanModel.countDocuments(
				activeBanFilter({ $in: [STEAM_ID, "76561198000000043"] }, NOW)
			)
		).toBe(2);
	});

	test("the user mirror counts until its expiry", () => {
		expect(userMirrorBanned({ banned: true }, NOW)).toBe(true);
		expect(userMirrorBanned({ banExpires: at(1), banned: true }, NOW)).toBe(
			true
		);
		expect(userMirrorBanned({ banExpires: at(-1), banned: true }, NOW)).toBe(
			false
		);
		expect(userMirrorBanned({ banExpires: at(1), banned: false }, NOW)).toBe(
			false
		);
	});
});

describe("the sign-in mirror", () => {
	test("copies the longest active row onto the user", async () => {
		const userId = await makeUser();
		expect(await mirrorSteamBan(userId, STEAM_ID, NOW)).toBe(false);
		expect((await UserModel.findById(userId).lean())?.banned).not.toBe(true);
		await banRow({ expiresAt: at(2), lengthSeconds: 7200, reason: "Timed" });
		expect(await mirrorSteamBan(userId, STEAM_ID, NOW)).toBe(true);
		expect(await UserModel.findById(userId).lean()).toMatchObject({
			banExpires: at(2),
			banned: true,
			banReason: "Timed",
		});
		await banRow({ permanent: true, reason: "Forever" });
		await mirrorSteamBan(userId, STEAM_ID, NOW);
		expect(await UserModel.findById(userId).lean()).toMatchObject({
			banExpires: null,
			banned: true,
			banReason: "Forever",
		});
	});

	test("never shortens a ban the user already carries", async () => {
		const userId = await makeUser({ banned: true, banReason: "Website" });
		const ban = { expiresAt: at(1), reason: "In game" };
		expect(await raiseUserBan(userId, ban, NOW)).toBe(false);
		expect(await UserModel.findById(userId).lean()).toMatchObject({
			banned: true,
			banReason: "Website",
		});
		await UserModel.updateOne({ _id: userId }, { $set: { banExpires: at(5) } });
		expect(await raiseUserBan(userId, ban, NOW)).toBe(false);
		expect(
			await raiseUserBan(userId, { expiresAt: at(9), reason: "Longer" }, NOW)
		).toBe(true);
		expect(await UserModel.findById(userId).lean()).toMatchObject({
			banExpires: at(9),
			banReason: "Longer",
		});
	});
});
