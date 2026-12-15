// A ban can be older than the account: an in-game ban of a player who never
// signed in, or an imported legacy ban, is only a `Ban` row. Every Steam
// sign-in copies an active row onto the user before the session is created
// (`onSteamSignIn`), so the Better Auth ban check refuses the first sign-in.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { BanModel, mongoose, ProfileModel, SessionModel, UserModel } =
	await import("@hype/db");
const { onSteamSignIn } = await import("@hype/auth/lib/profile");
const { auth } = await import("../../services");

const HOUR = 3_600_000;
let seq = 0;
const nextSteamId = () => {
	seq += 1;
	return String(76_561_198_450_000_000n + BigInt(seq));
};

/** What the Steam plugin does after Steam verified the SteamID64. */
async function steamSignIn(steamId: string, isNewUser = true) {
	const ctx = await auth.$context;
	const email = `${steamId}@steam.invalid`;
	const existing = await ctx.internalAdapter.findUserByEmail(email);
	const user =
		existing?.user ??
		(await ctx.internalAdapter.createUser(
			{ email, emailVerified: false, name: `Steam ${steamId}`, steamId },
			{ method: "steam" }
		));
	await onSteamSignIn({ isNewUser, steamId, summary: null, user } as Parameters<
		typeof onSteamSignIn
	>[0]);
	return {
		session: () => ctx.internalAdapter.createSession(user.id),
		userId: user.id,
	};
}

const banRow = (steamId: string, until?: Date) =>
	BanModel.create({
		expiresAt: until,
		lengthSeconds: until ? 3600 : 0,
		permanent: !until,
		reason: "Aimbot",
		steamId,
	});

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);
beforeEach(async () => {
	await Promise.all([BanModel.deleteMany({}), SessionModel.deleteMany({})]);
});
afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("ban, then sign-up", () => {
	test("a SteamID banned before it has an account is refused at its first sign-in", async () => {
		const steamId = nextSteamId();
		await banRow(steamId);
		const signIn = await steamSignIn(steamId);
		const user = await UserModel.findById(signIn.userId).lean();
		expect(user).toMatchObject({
			banExpires: null,
			banned: true,
			banReason: "Aimbot",
		});
		await expect(signIn.session()).rejects.toMatchObject({
			body: { code: "BANNED_USER" },
		});
		expect(await SessionModel.countDocuments({ userId: signIn.userId })).toBe(
			0
		);
		// The profile exists all the same: /banned shows the ban and takes an appeal.
		expect(await ProfileModel.countDocuments({ steamId })).toBe(1);
	});

	test("a timed ban refuses until it ends and carries its expiry", async () => {
		const steamId = nextSteamId();
		const until = new Date(Date.now() + HOUR);
		await banRow(steamId, until);
		const signIn = await steamSignIn(steamId);
		const user = await UserModel.findById(signIn.userId).lean();
		expect(user?.banned).toBe(true);
		expect(user?.banExpires?.getTime()).toBe(until.getTime());
		await expect(signIn.session()).rejects.toMatchObject({
			body: { code: "BANNED_USER" },
		});
	});

	test("a user the game created before the ban row is refused too", async () => {
		const steamId = nextSteamId();
		// The game makes the user at the first session (no mirror, no account).
		const first = await steamSignIn(steamId);
		await first.session();
		await SessionModel.deleteMany({ userId: first.userId });
		await banRow(steamId);
		const again = await steamSignIn(steamId, false);
		await expect(again.session()).rejects.toMatchObject({
			body: { code: "BANNED_USER" },
		});
	});

	test("no ban, an expired ban and a revoked ban let the player in", async () => {
		const clean = await steamSignIn(nextSteamId());
		expect((await clean.session()).userId).toBe(clean.userId);
		const expiredId = nextSteamId();
		await banRow(expiredId, new Date(Date.now() - 1000));
		const expired = await steamSignIn(expiredId);
		expect((await expired.session()).userId).toBe(expired.userId);
		const revokedId = nextSteamId();
		const row = await banRow(revokedId);
		await BanModel.updateOne(
			{ _id: row._id },
			{ $set: { revokedAt: new Date() } }
		);
		const revoked = await steamSignIn(revokedId);
		expect((await revoked.session()).userId).toBe(revoked.userId);
		expect((await UserModel.findById(revoked.userId).lean())?.banned).not.toBe(
			true
		);
	});
});
