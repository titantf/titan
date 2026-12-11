// Retention rules by age, against the local replica set: chat, joins and
// leaves, notifications and the device list, and every hold (active bans,
// open tickets) that keeps a player's rows.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	ChatMessageModel,
	DeviceSessionModel,
	mongoose,
	NotificationModel,
	ServerConnectModel,
	ServerDisconnectModel,
	SessionModel,
	TICKET_STATUS,
} from "@hype/db";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { RETENTION_RULES, STATS_SOURCE_RULES } from "./rules";
import { runRetention } from "./sweep";
import {
	closeRetentionDb,
	daysAgo,
	emptyCollections,
	insertBan,
	insertChat,
	insertReply,
	insertRow,
	insertTicket,
	insertUser,
	newSteamId,
	openRetentionDb,
	remaining,
	SETUP_TIMEOUT_MS,
	stillThere,
} from "./test-helpers";

// The stats source rules are kept but not run (./rules); their holds and
// periods are still tested here, so the run gets them explicitly.
const sweep = () =>
	runRetention({
		limits: { pauseMs: 0 },
		mode: "delete",
		rules: [...STATS_SOURCE_RULES, ...RETENTION_RULES],
	});

beforeAll(() => openRetentionDb(SERVER_TEST_DB_URL), SETUP_TIMEOUT_MS);
afterAll(closeRetentionDb);
beforeEach(emptyCollections);

describe("chat messages, 12 months", () => {
	test("deletes lines older than the period and keeps newer ones", async () => {
		const player = await insertUser();
		const old = await insertChat(player, daysAgo(367));
		const young = await insertChat(player, daysAgo(365));
		const anonymous = await insertChat({ steamId: newSteamId() }, daysAgo(400));
		await sweep();
		expect(await stillThere(ChatMessageModel, old)).toBe(false);
		expect(await stillThere(ChatMessageModel, anonymous)).toBe(false);
		expect(await stillThere(ChatMessageModel, young)).toBe(true);
	});

	test("keeps the lines of a player under an active ban, found by SteamID or user id", async () => {
		const banned = await insertUser();
		await insertBan(banned);
		const byUserOnly = await insertUser();
		await insertBan({ id: byUserOnly.id, steamId: newSteamId() });
		const temp = await insertUser();
		await insertBan(temp, { expiresAt: daysAgo(-5), permanent: false });
		const ids = [
			await insertChat({ steamId: banned.steamId }, daysAgo(500)),
			await insertChat(
				{ id: byUserOnly.id, steamId: newSteamId() },
				daysAgo(500)
			),
			await insertChat(temp, daysAgo(500)),
		];
		await sweep();
		expect(await remaining(ChatMessageModel, ids)).toEqual(ids.map(() => true));
	});

	test("the ban mirrored on the user holds; expired, revoked and lifted bans do not", async () => {
		const mirrored = await insertUser({ banned: true, banExpires: null });
		const expired = await insertUser();
		await insertBan(expired, { expiresAt: daysAgo(1), permanent: false });
		const revoked = await insertUser();
		await insertBan(revoked, { revokedAt: daysAgo(2) });
		const lapsedMirror = await insertUser({
			banExpires: daysAgo(1),
			banned: true,
		});
		const kept = await insertChat(mirrored, daysAgo(500));
		const gone = [
			await insertChat(expired, daysAgo(500)),
			await insertChat(revoked, daysAgo(500)),
			await insertChat(lapsedMirror, daysAgo(500)),
		];
		await sweep();
		expect(await stillThere(ChatMessageModel, kept)).toBe(true);
		expect(await remaining(ChatMessageModel, gone)).toEqual(
			gone.map(() => false)
		);
	});

	test("an open ticket holds its author and every player it names", async () => {
		const author = await insertUser();
		const namedInReply = await insertUser();
		const namedSteam3 = newSteamId();
		const nicknamed = await insertUser({ name: "Sneaky Pyro" });
		const ticket = await insertTicket(author, {
			message: `**Player Information**\n\n[U:1:${BigInt(namedSteam3) - 76_561_197_960_265_728n}]`,
			status: TICKET_STATUS.open,
		});
		await insertReply(
			ticket,
			author,
			`more: https://steamcommunity.com/profiles/${namedInReply.steamId}`
		);
		await insertTicket(author, {
			ref: { id: "sneaky pyro", type: "player" },
			status: TICKET_STATUS.supportReply,
		});
		const closedNamer = await insertUser();
		const unnamed = await insertUser();
		await insertTicket(closedNamer, { message: unnamed.steamId });
		const kept = [
			await insertChat(author, daysAgo(500)),
			await insertChat(namedInReply, daysAgo(500)),
			await insertChat({ steamId: namedSteam3 }, daysAgo(500)),
			await insertChat(nicknamed, daysAgo(500)),
		];
		const gone = [
			await insertChat(closedNamer, daysAgo(500)),
			await insertChat(unnamed, daysAgo(500)),
		];
		await sweep();
		expect(await remaining(ChatMessageModel, kept)).toEqual(
			kept.map(() => true)
		);
		expect(await remaining(ChatMessageModel, gone)).toEqual(
			gone.map(() => false)
		);
	});
});

describe("joins and leaves, 12 months", () => {
	test("deletes old joins and leaves, keeps new ones and held players' ones", async () => {
		const player = await insertUser();
		const banned = await insertUser();
		await insertBan(banned);
		const row = (p: typeof player) => ({ steamId: p.steamId, userId: p.id });
		const oldJoin = await insertRow(
			ServerConnectModel,
			daysAgo(367),
			row(player)
		);
		const newJoin = await insertRow(
			ServerConnectModel,
			daysAgo(300),
			row(player)
		);
		const heldJoin = await insertRow(
			ServerConnectModel,
			daysAgo(400),
			row(banned)
		);
		const oldLeave = await insertRow(
			ServerDisconnectModel,
			daysAgo(367),
			row(player)
		);
		const newLeave = await insertRow(
			ServerDisconnectModel,
			daysAgo(300),
			row(player)
		);
		const heldLeave = await insertRow(ServerDisconnectModel, daysAgo(400), {
			steamId: banned.steamId,
		});
		await sweep();
		expect(await stillThere(ServerConnectModel, oldJoin)).toBe(false);
		expect(await stillThere(ServerDisconnectModel, oldLeave)).toBe(false);
		expect(await remaining(ServerConnectModel, [newJoin, heldJoin])).toEqual([
			true,
			true,
		]);
		expect(
			await remaining(ServerDisconnectModel, [newLeave, heldLeave])
		).toEqual([true, true]);
	});
});

describe("notifications, 6 months", () => {
	test("deletes old ones, keeps new ones and those to or from a held player", async () => {
		const player = await insertUser();
		const banned = await insertUser();
		await insertBan(banned);
		const note = (to: typeof player, extra = {}) => ({
			recipientId: to.id,
			type: "test",
			...extra,
		});
		const old = await insertRow(NotificationModel, daysAgo(185), note(player));
		const young = await insertRow(
			NotificationModel,
			daysAgo(183),
			note(player)
		);
		const toHeld = await insertRow(
			NotificationModel,
			daysAgo(400),
			note(banned)
		);
		const fromHeld = await insertRow(
			NotificationModel,
			daysAgo(400),
			note(player, { senderId: banned.id })
		);
		await sweep();
		expect(await stillThere(NotificationModel, old)).toBe(false);
		expect(
			await remaining(NotificationModel, [young, toHeld, fromHeld])
		).toEqual([true, true, true]);
	});
});

describe("device list, 90 days", () => {
	const session = async (userId: mongoose.Types.ObjectId, expiresAt: Date) => {
		const _id = new mongoose.Types.ObjectId();
		await SessionModel.collection.insertOne({
			_id,
			createdAt: daysAgo(200),
			expiresAt,
			token: `t-${String(_id)}`,
			updatedAt: new Date(),
			userId,
		});
		return _id;
	};

	test("deletes old imported rows and rows of ended sessions, never a valid session's", async () => {
		const player = await insertUser();
		const live = await session(player.id, daysAgo(-3));
		const ended = await session(player.id, daysAgo(1));
		const device = (extra = {}) => ({
			ip: "203.0.113.9",
			steamId: player.steamId,
			userId: player.id,
			...extra,
		});
		const legacy = await insertRow(
			DeviceSessionModel,
			daysAgo(91),
			device({ legacyId: 7 })
		);
		const youngLegacy = await insertRow(
			DeviceSessionModel,
			daysAgo(89),
			device()
		);
		const ofLive = await insertRow(
			DeviceSessionModel,
			daysAgo(150),
			device({ sessionId: live })
		);
		const ofEnded = await insertRow(
			DeviceSessionModel,
			daysAgo(150),
			device({ sessionId: ended })
		);
		await sweep();
		expect(await stillThere(DeviceSessionModel, legacy)).toBe(false);
		expect(await stillThere(DeviceSessionModel, ofEnded)).toBe(false);
		expect(await stillThere(DeviceSessionModel, youngLegacy)).toBe(true);
		expect(await stillThere(DeviceSessionModel, ofLive)).toBe(true);
		expect(await stillThere(SessionModel, live)).toBe(true);
		expect(await stillThere(SessionModel, ended)).toBe(true);
	});

	test("keeps a held player's old device rows", async () => {
		const banned = await insertUser();
		await insertBan(banned);
		const legacy = await insertRow(DeviceSessionModel, daysAgo(400), {
			steamId: banned.steamId,
		});
		await sweep();
		expect(await stillThere(DeviceSessionModel, legacy)).toBe(true);
	});
});
