// bun test apps/server/src/services/chat — runs against the local replica set.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	spyOn,
	test,
} from "bun:test";

import {
	ChatMapChangeModel,
	ChatMessageModel,
	mongoose,
	ProfileModel,
	UserModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { dns } from "../servers/steam-link";
import type { ObjectId } from "./db";
import type { ChatActor } from "./emotes";
import { ChatHub } from "./live/hub";
import { frameOf } from "./live/web";
import {
	GLOBAL_LINES_PER_MINUTE,
	type MapChangeRow,
	recordMapChange,
} from "./map-changes";
import { listMessages, openChannel } from "./messages";
import { registerChatServerDirectory } from "./servers";

const DB_URL = process.env.CHAT_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;
const channel = "5.6.7.8:27015";

async function makeUser(): Promise<ChatActor> {
	const steamId = "76561198000000901";
	const user = await UserModel.create({
		email: `${steamId}@steam.invalid`,
		name: "mapper",
		role: "user",
		steamId,
	});
	await ProfileModel.create({
		name: "Mapper",
		score: 0,
		steamId,
		userId: user._id as ObjectId,
	});
	return { plusUntil: null, role: "user", steamId, userId: String(user._id) };
}

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[ChatMapChangeModel, ChatMessageModel, ProfileModel, UserModel].map((m) =>
			m.createCollection().then(() => m.syncIndexes())
		)
	);
	registerChatServerDirectory({
		listServers: () =>
			Promise.resolve([
				{
					connecting: 0,
					countryId: "SG",
					flagId: "sg",
					hostname: "Titan.TF [SG] | Payload",
					ip: channel,
					map: "pl_upward",
					online: true,
					players: 0,
					regionId: "SEA",
					slots: 24,
				},
			]),
		playersIn: () => Promise.resolve([]),
		presenceEvents: () => Promise.resolve([]),
	});
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await Promise.all([
		ChatMapChangeModel.deleteMany({}),
		ChatMessageModel.deleteMany({}),
		ProfileModel.deleteMany({}),
		UserModel.deleteMany({}),
	]);
});

describe("map change markers", () => {
	const t0 = Date.now() - 60 * 60_000;
	const at = (minute: number) => new Date(t0 + minute * 60_000);
	const start = (eventId: string, minute: number, map: string) =>
		recordMapChange({ at: at(minute), channel, eventId, map });

	test("stored once per event, in open, older pages and polls", async () => {
		const me = await makeUser();
		await start("e1", 0, "pl_upward");
		await start("e1", 0, "pl_upward"); // the same event sent again
		await start("e2", 1, "pl_upward"); // a reload of the running map
		const ids: string[] = [];
		for (const minute of [2, 10, 20]) {
			// biome-ignore lint/performance/noAwaitInLoops: ordered ids
			const row = await ChatMessageModel.create({
				channel,
				createdAt: at(minute),
				map: "pl_upward",
				message: `line ${minute}`,
				steamId: me.steamId,
			});
			ids.push(String(row._id));
		}
		await start("e3", 15, "koth_harvest_final");

		const opened = await openChannel(channel, me);
		expect(opened.maps?.map((m) => [m.map, m.mode])).toEqual([
			["pl_upward", "Payload"],
			["koth_harvest_final", "King of the Hill"],
		]);
		// No server named: markers of the server channel only.
		expect((await openChannel("global", me)).maps).toEqual([]);

		// The page below the newest line holds the line at 10 and the start at 15.
		const older = await listMessages(channel, { before: ids[2], limit: 1 }, me);
		expect(older.items.map((m) => m.message)).toEqual(["line 10"]);
		expect(older.maps?.map((m) => m.map)).toEqual(["koth_harvest_final"]);

		const quiet = await listMessages(
			channel,
			{ after: ids[2], eventsAfter: at(16) },
			me
		);
		expect(quiet.maps).toEqual([]);
		await start("e4", 30, "cp_dustbowl");
		const polled = await listMessages(
			channel,
			{ after: ids[2], eventsAfter: at(16) },
			me
		);
		expect(polled.maps?.map((m) => m.map)).toEqual(["cp_dustbowl"]);
		expect(polled.cursor.eventsAfter).toEqual(at(30));
	});
});

describe("map change lines in Global", () => {
	const t0 = Date.now() - 3 * 60 * 60_000;
	const at = (minute: number) => new Date(t0 + minute * 60_000);
	const server = { connect: "ml.titan.tf:27015", name: "Titan.TF SG x1000" };
	const line = (eventId: string, minute: number, map: string, ip = channel) =>
		recordMapChange({ at: at(minute), channel: ip, eventId, map, server });

	test("one line per real change of a server, rate-limited", async () => {
		// The server goes by a name; Steam needs its number (#1457).
		const ipv4 = spyOn(dns, "ipv4").mockResolvedValue("203.0.113.5");
		const me = await makeUser();
		await line("g1", 0, "pl_upward"); // first start known: nothing to compare
		await line("g2", 10, "koth_harvest_final"); // a new map: a line
		await line("g2", 10, "koth_harvest_final"); // the same event again
		await line("g3", 12, "cp_dustbowl"); // within the server's gap: marker only
		await line("g4", 30, "cp_dustbowl"); // a restart on the running map
		await recordMapChange({
			at: at(40),
			channel,
			eventId: "g5",
			map: "pl_badwater",
			server: null, // a replay, or a server that is not public
		});
		await line("g6", 50, "pl_upward");

		const global = await openChannel("global", me);
		expect(global.maps?.map((m) => [m.map, m.server])).toEqual([
			[
				"koth_harvest_final",
				{
					connectUrl: "steam://connect/203.0.113.5:27015",
					name: "[SG] x1000",
				},
			],
			[
				"pl_upward",
				{
					connectUrl: "steam://connect/203.0.113.5:27015",
					name: "[SG] x1000",
				},
			],
		]);
		ipv4.mockRestore();
		// The server's own channel keeps a marker for every start, unnamed.
		const own = await openChannel(channel, me);
		expect(own.maps?.map((m) => m.map)).toEqual([
			"pl_upward",
			"koth_harvest_final",
			"cp_dustbowl",
			"cp_dustbowl",
			"pl_badwater",
			"pl_upward",
		]);
		expect(own.maps?.some((m) => m.server)).toBe(false);

		const polled = await listMessages("global", { eventsAfter: at(20) }, me);
		expect(polled.maps?.map((m) => m.map)).toEqual(["pl_upward"]);
	});

	test("servers changing together: a few lines a minute", async () => {
		for (const i of [1, 2, 3, 4, 5]) {
			const ip = `1.1.1.${i}:27015`;
			// biome-ignore lint/performance/noAwaitInLoops: one server after the other
			await line(`a${i}`, 0, "pl_upward", ip).then(() =>
				line(`b${i}`, 60, "koth_viaduct", ip)
			);
		}
		const rows = await ChatMapChangeModel.countDocuments({ global: true });
		expect(rows).toBe(GLOBAL_LINES_PER_MINUTE);
	});

	test("the live stream names the server in Global only", async () => {
		await line("s1", 0, "pl_upward");
		await line("s2", 10, "koth_harvest_final");
		const row = await ChatMapChangeModel.findOne({
			eventId: "s2",
		}).lean<MapChangeRow | null>();
		expect(row?.global).toBe(true);
		const hub = new ChatHub();
		const entry = hub.publish({ kind: "map", row: row as MapChangeRow });
		const viewer = { steamId: "76561198000000901" };
		const inGlobal = await frameOf(hub, entry, {
			...viewer,
			channel: "global",
		});
		expect(inGlobal?.event).toBe("map");
		expect(
			inGlobal?.event === "map" ? inGlobal.data.item.server?.name : null
		).toBe("[SG] x1000");
		const own = await frameOf(hub, entry, { ...viewer, channel });
		expect(
			own?.event === "map" ? own.data.item.server : "none"
		).toBeUndefined();

		const quiet = await ChatMapChangeModel.findOne({
			eventId: "s1",
		}).lean<MapChangeRow | null>();
		const unmarked = hub.publish({ kind: "map", row: quiet as MapChangeRow });
		expect(
			await frameOf(hub, unmarked, { ...viewer, channel: "global" })
		).toBeNull();
	});
});
