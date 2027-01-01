// A ban that stays when an account is deleted counts again for the account the
// same SteamID gets when the player comes back, on the website and in game.
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import type { GameServerCtx } from "../../game/core/types";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	GallerySubmitBanModel,
	mongoose,
	SecretSantaBanModel,
	ShadowBanModel,
	StrikeModel,
	TradeBanModel,
	UserModel,
} = await import("@hype/db");
const { onSteamSignIn } = await import("@hype/auth/lib/profile");
const { auth } = await import("../../../services");
const { ensureGamePlayer } = await import("../../game/core/players");
const { isSubmitBanned } = await import("../../gallery/submissions");
const { santaBanUntil } = await import("../../secret-santa/parcels");
const { tradeBannedAmong } = await import("../trade-bans");
const { eraseAccount } = await import("./delete");

setDefaultTimeout(60_000);

const DAY = 86_400_000;
const newId = () => new mongoose.Types.ObjectId();
const oid = (id: string) => new mongoose.Types.ObjectId(id);

let seq = 0;
const nextSteamId = () => {
	seq += 1;
	return String(76_561_198_660_000_000n + BigInt(seq));
};

const emailOf = (steamId: string) => `${steamId}@steam.invalid`;

async function createAccount(steamId: string) {
	const ctx = await auth.$context;
	return await ctx.internalAdapter.createUser(
		{
			email: emailOf(steamId),
			emailVerified: false,
			name: `Steam ${steamId}`,
			steamId,
		},
		{ method: "steam" }
	);
}

/** What the Steam plugin does after Steam verified the SteamID64. */
async function steamSignIn(steamId: string): Promise<string> {
	const ctx = await auth.$context;
	const existing = await ctx.internalAdapter.findUserByEmail(emailOf(steamId));
	const user = existing?.user ?? (await createAccount(steamId));
	await onSteamSignIn({
		isNewUser: !existing,
		steamId,
		summary: null,
		user,
	} as Parameters<typeof onSteamSignIn>[0]);
	return user.id;
}

const tradeBan = (steamId: string, userId: string) =>
	TradeBanModel.create({
		createdAt: new Date(),
		issuedById: newId(),
		reason: "scammed a player",
		steamId,
		userId: oid(userId),
	});

const santaBan = (steamId: string, userId: string) =>
	SecretSantaBanModel.create({
		eventId: newId(),
		expiresAt: new Date(Date.now() + DAY),
		steamId,
		userId: oid(userId),
		year: 2026,
	});

const isTradeBanned = async (userId: string) =>
	(await tradeBannedAmong([{ userId: oid(userId) }], new Date()))[0];

const erase = async (steamId: string, userId: string) => {
	const tally = await eraseAccount({ steamId, userId: oid(userId) });
	expect(tally.failed).toEqual([]);
	expect(await UserModel.exists({ _id: userId })).toBeNull();
};

beforeAll(async () => {
	await resetTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("a deleted account that comes back", () => {
	test("still has its bans after the next Steam sign-in", async () => {
		const [steamId, otherSteamId] = [nextSteamId(), nextSteamId()];
		const before = await steamSignIn(steamId);
		const other = await steamSignIn(otherSteamId);
		await tradeBan(steamId, before);
		await tradeBan(otherSteamId, other);
		await santaBan(steamId, before);
		await ShadowBanModel.create({
			createdAt: new Date(),
			expiresAt: new Date(Date.now() + DAY),
			issuedById: newId(),
			reason: "spam",
			steamId,
			userId: oid(before),
		});
		// A row from before the SteamID was kept on it.
		await GallerySubmitBanModel.create({
			byId: newId(),
			reason: "not a screenshot",
			userId: oid(before),
		});

		await erase(steamId, before);
		const after = await steamSignIn(steamId);
		expect(after).not.toBe(before);

		expect(await isTradeBanned(after)).toBe(true);
		expect(await santaBanUntil(oid(after), new Date())).not.toBeNull();
		expect(await isSubmitBanned(after)).toBe(true);
		expect(await ShadowBanModel.countDocuments({ userId: after })).toBe(1);

		// The ban of somebody else stays where it is.
		expect(await isTradeBanned(other)).toBe(true);
		expect(await TradeBanModel.countDocuments({ userId: after })).toBe(1);
	});

	test("still has its strikes, and one taken back stays taken back", async () => {
		const [steamId, otherSteamId] = [nextSteamId(), nextSteamId()];
		const before = await steamSignIn(steamId);
		const other = await steamSignIn(otherSteamId);
		const strike = (owner: string, userId: string, removedAt?: Date) =>
			StrikeModel.create({
				createdAt: new Date(),
				reason: "spam in chat",
				removedAt,
				source: "website",
				steamId: owner,
				userId: oid(userId),
			});
		await strike(steamId, before);
		await strike(steamId, before);
		await strike(steamId, before, new Date());
		await strike(otherSteamId, other);

		await erase(steamId, before);
		const after = await steamSignIn(steamId);
		const counted = (userId: string) =>
			StrikeModel.countDocuments({ removedAt: null, userId });
		expect(after).not.toBe(before);
		expect(await counted(after)).toBe(2);
		expect(await StrikeModel.countDocuments({ userId: after })).toBe(3);
		expect(await counted(other)).toBe(1);
	});

	test("still has its bans when it comes back in game first", async () => {
		const steamId = nextSteamId();
		const before = await steamSignIn(steamId);
		await tradeBan(steamId, before);
		await erase(steamId, before);

		const server = {
			_id: newId(),
			budgets: { newUsers: 10 },
		} as unknown as GameServerCtx;
		const { userId } = await ensureGamePlayer(server, steamId, "Back again");
		expect(String(userId)).not.toBe(before);
		expect(await isTradeBanned(String(userId))).toBe(true);
	});

	test("a lifted ban stays lifted, and a newer one does not stop the sign-in", async () => {
		const steamId = nextSteamId();
		const before = await steamSignIn(steamId);
		const lifted = await tradeBan(steamId, before);
		await TradeBanModel.updateOne(
			{ _id: lifted._id },
			{ $set: { liftedAt: new Date() } }
		);
		const ban = { byId: newId(), reason: "not a screenshot" };
		await GallerySubmitBanModel.create({ ...ban, userId: oid(before) });
		await erase(steamId, before);

		// Stopped again before the old row found its way back.
		const { id } = await createAccount(steamId);
		await GallerySubmitBanModel.create({ ...ban, userId: oid(id) });
		const after = await steamSignIn(steamId);
		expect(after).toBe(id);
		expect(await isTradeBanned(after)).toBe(false);
		expect(await isSubmitBanned(after)).toBe(true);
	});
});
