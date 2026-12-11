// serversLive(): the `servers` switch. False with no registered server (or
// only servers hidden from the list), true once one is listed, the answer
// reused for SERVERS_LIVE_TTL_MS, and a failed read false and not cached.
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setSystemTime,
	spyOn,
	test,
} from "bun:test";

import { GameServerModel, mongoose } from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import {
	clearServersLive,
	SERVERS_LIVE_TTL_MS,
	serversLive,
} from "./servers-live";

const register = (address: string, enabled = true) =>
	GameServerModel.create({
		address,
		alias: address,
		countryId: "SG",
		enabled,
		flagId: "sg",
		region: "SEA",
	});

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await GameServerModel.syncIndexes();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await GameServerModel.deleteMany({});
	clearServersLive();
});

afterEach(() => {
	setSystemTime();
});

describe("serversLive", () => {
	test("is false while no game server is registered", async () => {
		expect(await serversLive()).toBe(false);
	});

	test("is true once one server is registered and listed", async () => {
		await register("203.0.113.10:27015");
		expect(await serversLive()).toBe(true);
	});

	test("a server hidden from the list does not count", async () => {
		await register("203.0.113.11:27015", false);
		expect(await serversLive()).toBe(false);
	});

	test("reuses its answer for the TTL, then reads the registry again", async () => {
		const start = Date.now();
		setSystemTime(start);
		expect(await serversLive()).toBe(false);
		await register("203.0.113.12:27015");
		setSystemTime(start + SERVERS_LIVE_TTL_MS - 1000);
		expect(await serversLive()).toBe(false);
		setSystemTime(start + SERVERS_LIVE_TTL_MS + 1);
		expect(await serversLive()).toBe(true);
		expect(SERVERS_LIVE_TTL_MS).toBe(60_000);
	});

	test("reads the registry once per TTL", async () => {
		const exists = spyOn(GameServerModel, "exists");
		try {
			await Promise.all([serversLive(), serversLive()]);
			await serversLive();
			expect(exists).toHaveBeenCalledTimes(1);
		} finally {
			exists.mockRestore();
		}
	});

	test("a failed read is false and is not cached", async () => {
		await register("203.0.113.13:27015");
		const exists = spyOn(GameServerModel, "exists").mockImplementation(() => {
			throw new Error("database unavailable");
		});
		try {
			expect(await serversLive()).toBe(false);
		} finally {
			exists.mockRestore();
		}
		expect(await serversLive()).toBe(true);
	});
});
