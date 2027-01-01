// Player count alert (#409): one staff post each time a server goes over the
// number staff set, for all servers or its own. Dropping below re-arms it;
// restarts, a second API copy, map changes and outages never repeat it. No
// Discord: the post is injected.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	DiscordFeedPostModel,
	GameAlertModel,
	GameServerModel,
	JobRunModel,
	type mongoose,
	SERVERS_CONFIG_KEY,
	ServersConfigModel,
} from "@hype/db";

import type { PostResult } from "../../discord-feeds/post";
import { seedLive } from "../../servers/live-state/testing";
import { SERVER_WATCH_JOB, watchServers } from "./server-watch";
import { resetServerAdmin, setupServerAdmin } from "./testing";

type Id = mongoose.Types.ObjectId;

const T0 = new Date("2026-12-22T10:00:00Z").getTime();
const at = (minutes: number) => new Date(T0 + minutes * 60_000);

let posts: Record<string, unknown>[] = [];
let result: PostResult = "sent";

beforeAll(async () => {
	await setupServerAdmin();
}, 120_000);

beforeEach(async () => {
	await resetServerAdmin();
	posts = [];
	result = "sent";
	// The scheduler makes this row before the first run.
	await JobRunModel.create({ name: SERVER_WATCH_JOB });
	await ServersConfigModel.create({
		key: SERVERS_CONFIG_KEY,
		playerAlertAbove: 20,
	});
});

async function server(alias = "HK Hub", extra = {}): Promise<Id> {
	const doc = await GameServerModel.create({
		address: `${alias.replaceAll(" ", "-").toLowerCase()}.test:27015`,
		alias,
		apiKeyHash: `hash-${alias}`,
		...extra,
	});
	return doc._id;
}

/** `players` on the server `minutes` after T0, as its plugin reports them. */
const count = (id: Id, minutes: number, players: number, connecting = 0) =>
	seedLive(id, { connecting, map: "pl_upward", players }, at(minutes));

/** One run of the job; nothing is kept in memory between two of them. */
const watch = (minutes: number) =>
	watchServers({
		now: at(minutes),
		post: (_key, body) => {
			posts.push(body);
			return Promise.resolve(result);
		},
		settings: { entityPercent: 90, missedHeartbeats: 3 },
		upMs: 60 * 60_000,
	});

const isOpen = async (serverId: Id) =>
	(await GameAlertModel.exists({
		kind: "playersHigh",
		resolvedAt: null,
		serverId,
	})) !== null;

const posted = () => JSON.stringify(posts);

describe("crossing the number", () => {
	test("posts once while the count stays over it", async () => {
		const id = await server();
		await count(id, 0, 20);
		expect(await watch(0)).toMatchObject({ open: 0, posted: 0 });
		await count(id, 1, 21);
		expect(await watch(1)).toMatchObject({ open: 1, opened: 1, posted: 1 });
		expect(posted()).toContain("HK Hub");
		// Discord text: the map's "_" is escaped, and once more in the JSON.
		expect(posted()).toContain(
			"21 players on pl\\\\_upward, more than the 20 set"
		);
		await count(id, 2, 24);
		expect(await watch(2)).toMatchObject({ open: 1, posted: 0 });
		// Long after the hourly limit of the other alerts.
		await count(id, 200, 24);
		expect(await watch(200)).toMatchObject({ open: 1, posted: 0 });
		expect(posts).toHaveLength(1);
	});

	test("only dropping below it re-arms, also within the hour", async () => {
		const id = await server();
		await count(id, 0, 21);
		await watch(0);
		await count(id, 1, 20);
		await watch(1);
		expect(await isOpen(id)).toBe(true);
		await count(id, 2, 21);
		expect(await watch(2)).toMatchObject({ posted: 0 });

		await count(id, 3, 19);
		expect(await watch(3)).toMatchObject({ closed: 1, open: 0 });
		await count(id, 4, 22);
		expect(await watch(4)).toMatchObject({ opened: 1, posted: 1 });
		expect(posts).toHaveLength(2);
	});

	test("posts again when Discord never took the post", async () => {
		const id = await server();
		const row = {
			feed: "tickets" as const,
			key: `${SERVER_WATCH_JOB}:${at(0).toISOString()}`,
			staleAt: at(60),
		};
		await DiscordFeedPostModel.deleteMany({ key: row.key });
		result = "queued";
		await count(id, 0, 21);
		expect(await watch(0)).toMatchObject({ posted: 1 });
		await DiscordFeedPostModel.create({ ...row, state: "queued" });
		await count(id, 61, 21);
		expect(await watch(61)).toMatchObject({ open: 1, posted: 0 });

		await DiscordFeedPostModel.updateOne(
			{ key: row.key },
			{ $set: { state: "failed" } }
		);
		result = "sent";
		await count(id, 62, 21);
		expect(await watch(62)).toMatchObject({ open: 1, posted: 1 });
		await count(id, 200, 21);
		expect(await watch(200)).toMatchObject({ posted: 0 });
		await DiscordFeedPostModel.deleteMany({ key: row.key });
	});

	test("two API copies in the same minute send one post", async () => {
		await count(await server(), 0, 21);
		await Promise.all([watch(0), watch(0)]);
		expect(posts).toHaveLength(1);
		expect(await watch(1)).toMatchObject({ posted: 0 });
	});

	test("the alert says it was posted before Discord is asked", async () => {
		const id = await server();
		await count(id, 0, 21);
		let noted: unknown = null;
		await watchServers({
			now: at(0),
			post: async () => {
				const alert = await GameAlertModel.findOne({ serverId: id }).lean<{
					data: { postedAt: Date | null };
				}>();
				noted = alert?.data.postedAt;
				return "sent";
			},
		});
		expect(noted).toEqual(at(0));
	});

	test("a post Discord refused is tried again after an hour", async () => {
		const id = await server();
		result = "failed";
		await count(id, 0, 21);
		expect(await watch(0)).toMatchObject({ open: 1, posted: 0 });
		result = "sent";
		await count(id, 1, 21);
		expect(await watch(1)).toMatchObject({ posted: 0 });
		await count(id, 61, 21);
		expect(await watch(61)).toMatchObject({ posted: 1 });
	});
});

describe("not a drop", () => {
	test("players who reconnect after a map change", async () => {
		const id = await server();
		await count(id, 0, 24);
		await watch(0);
		await count(id, 1, 3, 21);
		expect(await watch(1)).toMatchObject({ closed: 0 });
		await count(id, 2, 24);
		expect(await watch(2)).toMatchObject({ posted: 0 });
		expect(posts).toHaveLength(1);
	});

	test("a server that does not answer", async () => {
		const id = await server();
		await count(id, 0, 24);
		await watch(0);
		await count(id, 1, 0);
		// Its last word is 9 minutes old: the count is unknown.
		expect(await watch(10)).toMatchObject({ closed: 0 });
		expect(await isOpen(id)).toBe(true);
	});
});

describe("which number", () => {
	test("a server's own number wins, and 0 is never", async () => {
		const own = await server("Own", { playerAlertAbove: 5 });
		const never = await server("Never", { playerAlertAbove: 0 });
		const shared = await server("Shared", { playerAlertAbove: null });
		await Promise.all([
			count(own, 0, 6),
			count(never, 0, 32),
			count(shared, 0, 20),
		]);
		expect(await watch(0)).toMatchObject({ open: 1, posted: 1 });
		expect(await isOpen(own)).toBe(true);
	});

	test("off by default, and turning it off closes the alert", async () => {
		const id = await server();
		await count(id, 0, 21);
		await watch(0);
		await ServersConfigModel.updateOne(
			{ key: SERVERS_CONFIG_KEY },
			{ $unset: { playerAlertAbove: 1 } }
		);
		expect(await watch(1)).toMatchObject({ closed: 1, open: 0 });
		expect(posts).toHaveLength(1);
	});
});
