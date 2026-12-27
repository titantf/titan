// Calls for players on Discord: by the titan.tf bot (#1339) or the webhook of
// the servers settings, and again later when Discord is busy. Nothing reaches
// Discord.
import { afterAll, beforeAll, expect, test } from "bun:test";

import {
	DiscordFeedPostModel,
	GameServerModel,
	HeartbeatSeedModel,
	mongoose,
	ServersConfigModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { retryPosts } from "../discord-feeds/post";
import { recordHeartbeat } from "./game";
import { broadcastSeeds } from "./jobs";

const DB_URL = process.env.SERVERS_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;

const STEAM_A = "76561198000004321";
const WEBHOOK = "https://discord.com/api/webhooks/1/abc";
const ROLE_ID = "123456789012345678";
const TARGET = {
	channelId: "223456789012345679",
	kind: "bot" as const,
	token: "bot-token",
};

const HEARTBEAT = {
	bots: 0,
	connecting: 0,
	currentWave: 0,
	gameVersion: "8622567",
	hostname: "Titan.TF [SG] | Machine Attacks",
	locked: false,
	map: "pl_badwater",
	mission: "",
	playerList: [],
	players: 1,
	pluginVersion: "1.0.0",
	slots: 24,
	smVersion: "1.11",
	status: "",
	totalWaves: 0,
};

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[DiscordFeedPostModel, HeartbeatSeedModel].map((m) => m.syncIndexes())
	);
	await ServersConfigModel.create({
		key: "servers",
		seedRoleId: ROLE_ID,
		seedWebhookUrl: WEBHOOK,
	});
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

/** A player calls for players on a new server. Returns the key of the post. */
async function ask(address: string) {
	const server = await GameServerModel.create({
		address,
		alias: address,
		countryId: "SG",
		flagId: "sg",
		region: "SEA",
	});
	await recordHeartbeat(server._id, HEARTBEAT);
	const seed = await HeartbeatSeedModel.create({
		serverId: server._id,
		steamId: STEAM_A,
	});
	return `seed:${String(seed._id)}`;
}

/** A Discord that answers the bot and the webhook with these statuses. */
function fakeDiscord(status: { bot: number; webhook: number }) {
	const calls: { body: Record<string, unknown>; url: string }[] = [];
	const fetchImpl = ((url: string, init?: RequestInit) => {
		if (init?.method !== "POST") {
			return Promise.resolve(Response.json({ type: 0 }));
		}
		calls.push({ body: JSON.parse(String(init.body)), url });
		const by = url.startsWith(WEBHOOK) ? "webhook" : "bot";
		return Promise.resolve(Response.json({ id: "42" }, { status: status[by] }));
	}) as typeof fetch;
	return { calls, fetchImpl };
}

const stateOf = async (key: string) =>
	(await DiscordFeedPostModel.findOne({ key }).lean())?.state;

test("as the titan.tf bot: pings the seed role, the webhook only when refused (#1339)", async () => {
	const status = { bot: 200, webhook: 200 };
	const { calls, fetchImpl } = fakeDiscord(status);

	const first = await ask("sg.bot1:27015");
	expect(await broadcastSeeds({ fetchImpl, target: TARGET })).toEqual({
		claimed: 1,
		sent: 1,
	});
	expect(calls).toHaveLength(1);
	expect(calls[0]?.url).toContain(`/channels/${TARGET.channelId}/messages`);
	expect(calls[0]?.body.allowed_mentions).toEqual({ roles: [ROLE_ID] });
	expect(calls[0]?.body.content).toContain(`<@&${ROLE_ID}>`);
	expect(await stateOf(first)).toBe("sent");

	status.bot = 403;
	await ask("sg.bot2:27015");
	expect((await broadcastSeeds({ fetchImpl, target: TARGET })).sent).toBe(1);
	expect(calls).toHaveLength(3);
	expect(calls[2]?.url).toStartWith(WEBHOOK);
});

test("a call Discord could not take is sent once, later, by the retry job", async () => {
	const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);
	const webhooks = { seeds: WEBHOOK };

	// No channel for the bot: the webhook is busy.
	const status = { bot: 403, webhook: 429 };
	const { calls, fetchImpl } = fakeDiscord(status);
	const busy = await ask("sg.busy:27015");
	expect(await broadcastSeeds({ fetchImpl, target: null })).toEqual({
		claimed: 1,
		sent: 1,
	});
	expect(await stateOf(busy)).toBe("queued");
	status.webhook = 200;
	await retryPosts({ fetchImpl, now: later(2), webhooks });
	await retryPosts({ fetchImpl, now: later(4), webhooks });
	expect(calls).toHaveLength(2);
	expect(calls[1]).toEqual(calls[0]);
	expect(await stateOf(busy)).toBe("sent");

	// The bot is refused and the webhook is down.
	status.webhook = 503;
	const down = await ask("sg.down:27015");
	await broadcastSeeds({ fetchImpl, target: TARGET });
	expect(await stateOf(down)).toBe("queued");
	status.webhook = 200;
	await retryPosts({ fetchImpl, now: later(2), webhooks });
	expect(await stateOf(down)).toBe("sent");
	expect(calls.at(-1)?.url).toStartWith(WEBHOOK);

	// Half an hour later nobody is waiting any more.
	status.webhook = 503;
	const old = await ask("sg.old:27015");
	await broadcastSeeds({ fetchImpl, target: null });
	status.webhook = 200;
	const before = calls.length;
	await retryPosts({ fetchImpl, now: later(31), webhooks });
	expect(calls).toHaveLength(before);
	expect(await stateOf(old)).toBe("failed");
});
