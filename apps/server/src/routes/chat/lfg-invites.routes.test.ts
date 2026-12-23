// Party invites (#494): POST /api/chat/lfg/invites. One notification per
// player and party, the push to the game server the player is on, and who may
// not be invited. Needs the server env (like chat.routes.test.ts).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const db = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");

const {
	ActivityModel,
	BlockModel,
	GamePlayerPushModel,
	GamePresenceModel,
	LfgPartyModel,
	mongoose,
	NotificationModel,
	ProfileModel,
} = db;
const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const PATH = "/api/chat/lfg/invites";
const TITLE = "Payload: all night";

interface TestUser {
	cookie: string;
	id: string;
	name: string;
	steamId: string;
}

let seq = 0;
async function makeUser(): Promise<TestUser> {
	seq += 1;
	const ctx = await auth.$context;
	const steamId = `765611980000${String(49_400 + seq)}`;
	const name = `inviter-${seq}`;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name,
			role: "user",
			steamId,
		},
		{ method: "admin" }
	);
	await ProfileModel.collection.insertOne({
		activityStreak: 0,
		gems: 0,
		name,
		steamId,
		userId: new mongoose.Types.ObjectId(user.id),
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		name,
		steamId,
	};
}

const makeParty = (leader: TestUser, ageMs = 0) =>
	LfgPartyModel.create({
		createdAt: new Date(Date.now() - ageMs),
		leaderId: new mongoose.Types.ObjectId(leader.id),
		players: 5,
		steamId: leader.steamId,
		title: TITLE,
	});

const invite = (steamId: string, user?: TestUser) =>
	app.request(PATH, {
		body: JSON.stringify({ steamId }),
		headers: {
			"content-type": "application/json",
			"idempotency-key": randomUUID(),
			origin: ORIGIN,
			...(user ? { cookie: user.cookie } : {}),
		},
		method: "POST",
	});

const errorCode = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

const invitesOf = (user: TestUser) =>
	NotificationModel.find({
		recipientId: new mongoose.Types.ObjectId(user.id),
		type: "lfg.invite",
	}).lean();

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[
			db.UserModel,
			db.IdempotencyRecordModel,
			ActivityModel,
			BlockModel,
			GamePlayerPushModel,
			GamePresenceModel,
			LfgPartyModel,
			NotificationModel,
			ProfileModel,
		].map((m) => m.createCollection().then(() => m.syncIndexes()))
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("POST /api/chat/lfg/invites", () => {
	test("the player gets one notification that links to the party", async () => {
		const [leader, guest] = [await makeUser(), await makeUser()];
		const party = await makeParty(leader);
		const res = await invite(guest.steamId, leader);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({
			partyId: String(party._id),
			status: "invited",
			title: TITLE,
		});
		const again = await invite(guest.steamId, leader);
		expect(await again.json()).toMatchObject({ status: "already" });

		const rows = await invitesOf(guest);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			category: "activity",
			message: `${leader.name} invited you to join their party: "${TITLE}"`,
			payload: { href: `/servers/parties?q=${leader.steamId}` },
			title: "Party invite",
		});
		expect(String(rows[0]?.senderId)).toBe(leader.id);
		// Not on a game server: nothing waits for one.
		expect(
			await GamePlayerPushModel.countDocuments({ steamId: guest.steamId })
		).toBe(0);

		const list = await app.request("/api/core/notifications", {
			headers: { cookie: guest.cookie, origin: ORIGIN },
		});
		const page = (await list.json()) as {
			items: { actor: { steamId: string } | null; href: string }[];
		};
		expect(page.items[0]).toMatchObject({
			actor: { steamId: leader.steamId },
			href: `/servers/parties?q=${leader.steamId}`,
		});
	});

	test("a player on a game server is told there too, once", async () => {
		const [leader, guest] = [await makeUser(), await makeUser()];
		await makeParty(leader);
		await GamePresenceModel.create({
			endedAt: null,
			installId: "install-494",
			lastSeenAt: new Date(),
			serverId: new mongoose.Types.ObjectId(),
			sessionId: "install-494:1",
			startedAt: new Date(),
			steamId: guest.steamId,
			userId: new mongoose.Types.ObjectId(guest.id),
		});
		await invite(guest.steamId, leader);
		await invite(guest.steamId, leader);
		const pushes = await GamePlayerPushModel.find({
			steamId: guest.steamId,
		}).lean();
		expect(pushes).toHaveLength(1);
		expect(pushes[0]?.notice).toMatchObject({
			data: { from: leader.name, title: TITLE },
			kind: "party.invite",
		});
	});

	test("without a party on the board there is nothing to invite to", async () => {
		const [leader, guest] = [await makeUser(), await makeUser()];
		const none = await invite(guest.steamId, leader);
		expect(none.status).toBe(404);
		expect(await errorCode(none)).toBe("NO_PARTY");
		await makeParty(leader, 7 * 3_600_000);
		const old = await invite(guest.steamId, leader);
		expect(await errorCode(old)).toBe("NO_PARTY");
		expect(await invitesOf(guest)).toHaveLength(0);
	});

	test("not yourself, not an unknown player, not signed out", async () => {
		const leader = await makeUser();
		await makeParty(leader);
		const self = await invite(leader.steamId, leader);
		expect(self.status).toBe(400);
		expect(await errorCode(self)).toBe("CANNOT_INVITE_SELF");
		const unknown = await invite("76561198999999999", leader);
		expect(unknown.status).toBe(404);
		expect(await errorCode(unknown)).toBe("PLAYER_NOT_FOUND");
		expect((await invite("abc", leader)).status).toBe(400);
		expect((await invite(leader.steamId)).status).toBe(401);
	});

	test("a player who blocked the leader is not reached", async () => {
		const [leader, guest] = [await makeUser(), await makeUser()];
		await makeParty(leader);
		await BlockModel.create({
			blockedId: new mongoose.Types.ObjectId(leader.id),
			blockerId: new mongoose.Types.ObjectId(guest.id),
		});
		const res = await invite(guest.steamId, leader);
		expect(res.status).toBe(403);
		expect(await errorCode(res)).toBe("BLOCKED");
		expect(await invitesOf(guest)).toHaveLength(0);
	});
});
