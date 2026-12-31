// Settings > Connections: what waits for the Discord bot to send stops when
// the player disconnects Discord or turns its messages off (#6102).
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { routeHarness, type TestUser } from "../../testing/route-harness";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { AccountModel, mongoose, SupportRelayModel } = await import("@hype/db");
const { app, makeUser, origin } = await routeHarness();

const PATH = "/api/core/settings/connections/discord";

let player: TestUser;
let other: TestUser;

const discordOf = (user: TestUser) => `discord-${user.steamId}`;

const change = async (method: "DELETE" | "PATCH", body?: unknown) => {
	const res = await app.request(PATH, {
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		headers: {
			"content-type": "application/json",
			cookie: player.cookie,
			origin,
		},
		method,
	});
	expect(res.status).toBe(200);
};

const waiting = async () =>
	(await SupportRelayModel.find({ state: "pending" }).lean())
		.map((row) => row.text)
		.sort();

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

beforeEach(async () => {
	await SupportRelayModel.deleteMany({});
	player = await makeUser();
	other = await makeUser();
	await AccountModel.create(
		[player, other].map((user) => ({
			accountId: discordOf(user),
			messageMe: true,
			providerId: "discord",
			userId: new mongoose.Types.ObjectId(user.id),
		}))
	);
	const mine = { channel: "discord" as const, target: discordOf(player) };
	await SupportRelayModel.create([
		{ ...mine, text: "answer", ticketNumber: 12 },
		{ ...mine, text: "old answer", ticketId: new mongoose.Types.ObjectId() },
		{ ...mine, text: "hunt" },
		{ ...mine, state: "sent", text: "sent before", ticketNumber: 11 },
		{ channel: "discord", target: discordOf(other), text: "other player" },
		{ channel: "steam", target: player.steamId, text: "steam chat" },
	]);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("disconnecting Discord drops what waits for that account only", async () => {
	await change("DELETE");
	expect(await waiting()).toEqual(["other player", "steam chat"]);
	expect(await SupportRelayModel.countDocuments({ state: "sent" })).toBe(1);
});

test("turning messages off keeps the answers to the player's tickets", async () => {
	await change("PATCH", { showInChat: false });
	await change("PATCH", { messageMe: true });
	expect(await waiting()).toHaveLength(5);
	await change("PATCH", { messageMe: false });
	expect(await waiting()).toEqual([
		"answer",
		"old answer",
		"other player",
		"steam chat",
	]);
});
