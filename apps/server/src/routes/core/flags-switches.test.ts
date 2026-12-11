// GET /api/core/flags/switches: the env switches that hold guilds, factions
// and item history off (lib/feature-gate.ts), reported signed out as on/off
// booleans and nothing else, from the same featureOn the API gates use.
// Guilds are on and the others off here, so one answer shows both states.
// `servers` follows the game server registry (services/servers/servers-live.ts).
import { afterAll, beforeEach, describe, expect, test } from "bun:test";

import { SERVER_TEST_DB_URL } from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GUILDS_API_ENABLED = "true";
// Unset, as in production: the feature stays off.
delete process.env.FACTIONS_API_ENABLED;
delete process.env.ITEMS_HISTORY_ENABLED;

const { GameServerModel, mongoose } = await import("@hype/db");
const { featureSwitchesResponseSchema } = await import("@hype/contracts/flags");
const { createApp } = await import("../../app");
const { featureOn } = await import("../../lib/feature-gate");
const { clearServersLive } = await import(
	"../../services/servers/servers-live"
);

const app = createApp();

afterAll(async () => {
	await GameServerModel.deleteMany({});
	await mongoose.disconnect();
});

beforeEach(async () => {
	await GameServerModel.deleteMany({});
	clearServersLive();
});

const switches = async () =>
	(await (await app.request("/api/core/flags/switches")).json()) as Record<
		string,
		unknown
	>;

describe("GET /api/core/flags/switches", () => {
	test("answers each switch as featureOn reads it, publicly cacheable", async () => {
		const res = await app.request("/api/core/flags/switches");
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toStartWith("public");
		const body = await res.json();
		expect(body).toEqual({
			factions: featureOn("FACTIONS_API_ENABLED"),
			guilds: featureOn("GUILDS_API_ENABLED"),
			items: featureOn("ITEMS_HISTORY_ENABLED"),
			servers: false,
		});
		expect(body).toEqual({
			factions: false,
			guilds: true,
			items: false,
			servers: false,
		});
	});

	test("exposes only the on/off booleans", async () => {
		const body = await switches();
		expect(Object.keys(body).sort()).toEqual([
			"factions",
			"guilds",
			"items",
			"servers",
		]);
		expect(featureSwitchesResponseSchema.safeParse(body).success).toBe(true);
		expect(
			featureSwitchesResponseSchema.safeParse({ ...body, shop: true }).success
		).toBe(false);
	});

	test("servers is off with no registered server and on with one", async () => {
		expect((await switches()).servers).toBe(false);
		await GameServerModel.create({
			address: "203.0.113.20:27015",
			alias: "203.0.113.20:27015",
			countryId: "SG",
			flagId: "sg",
			region: "SEA",
		});
		clearServersLive();
		expect((await switches()).servers).toBe(true);
		await GameServerModel.deleteMany({});
		clearServersLive();
		expect((await switches()).servers).toBe(false);
	});

	test("the gated APIs agree with the switches", async () => {
		expect((await app.request("/api/factions")).status).toBe(404);
		expect((await app.request("/api/items/history/1")).status).toBe(404);
		// The drops feed is not part of the items switch.
		expect((await app.request("/api/items/drops")).status).toBe(200);
		expect((await app.request("/api/guilds")).status).not.toBe(404);
	});
});
