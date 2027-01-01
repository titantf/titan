// The anti-cheat's detections on a player's staff page (#2911): staff read
// them, the player and everyone else do not.
import { describe, expect, test } from "bun:test";
import type { AnticheatDetectionsList } from "@hype/contracts/anticheat-detections";
import { AnticheatDetectionModel, mongoose } from "@hype/db";

import { loadParityAdminSuite } from "./parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();

const pathOf = (userId: string) =>
	`/api/admin/users/${userId}/anticheat-detections`;

describe("GET /users/:id/anticheat-detections", () => {
	test("staff see them, also from before the player signed up", async () => {
		const player = await makeUser("user");
		const row = {
			firstAt: new Date("2026-12-01T10:00:00Z"),
			lastAt: new Date("2026-12-01T11:00:00Z"),
			name: "Ann",
			serverId: new mongoose.Types.ObjectId(),
			serverName: "Titan test",
			steamId: player.steamId,
		};
		await AnticheatDetectionModel.create([
			{ ...row, counts: { bhop: 1 }, lagging: { bhop: 0 } },
			{
				...row,
				counts: { cmdnumSpike: 4, silentAim: 6 },
				firstAt: new Date("2026-12-02T10:00:00Z"),
				lagging: { cmdnumSpike: 4, silentAim: 0 },
				lastAt: new Date("2026-12-02T10:00:00Z"),
				userId: player.id,
			},
		]);
		const res = await call("GET", pathOf(player.id), { user: staff.mod });
		expect(res.status).toBe(200);
		const { items } = (await res.json()) as AnticheatDetectionsList;
		expect(items.map((item) => item.lastAt)).toEqual([
			"2026-12-02T10:00:00.000Z",
			"2026-12-01T11:00:00.000Z",
		]);
		expect(items[0]).toMatchObject({
			kinds: [
				{ count: 6, label: "Silent aim", lagging: 0 },
				{ count: 4, label: "Command number jump", lagging: 4 },
			],
			name: "Ann",
			server: "Titan test",
		});
	});

	test("nobody else, the player included", async () => {
		const player = await makeUser("user");
		expect((await call("GET", pathOf(player.id))).status).toBe(401);
		const own = await call("GET", pathOf(player.id), { user: player });
		expect(own.status).toBe(403);
	});
});

describe("GET /anticheat-detections/:steamId", () => {
	const STEAM_ID = "76561197960265999";
	const PATH = `/api/admin/anticheat-detections/${STEAM_ID}`;

	test("staff see those of a Steam account without a titan.tf account (#6454)", async () => {
		const at = new Date("2026-12-03T10:00:00Z");
		const row = {
			counts: { silentAim: 2 },
			firstAt: at,
			lagging: { silentAim: 0 },
			lastAt: at,
			name: "Bob",
			serverId: new mongoose.Types.ObjectId(),
			serverName: "Titan test",
		};
		await AnticheatDetectionModel.create([
			{ ...row, steamId: STEAM_ID },
			{ ...row, name: "Somebody else", steamId: "76561197960265998" },
		]);
		const res = await call("GET", PATH, { user: staff.mod });
		expect(res.status).toBe(200);
		const { items } = (await res.json()) as AnticheatDetectionsList;
		expect(items.map((item) => item.name)).toEqual(["Bob"]);
	});

	test("nobody else, and only a SteamID64", async () => {
		const player = await makeUser("user");
		expect((await call("GET", PATH)).status).toBe(401);
		expect((await call("GET", PATH, { user: player })).status).toBe(403);
		const wrong = await call("GET", "/api/admin/anticheat-detections/123", {
			user: staff.mod,
		});
		expect(wrong.status).toBe(400);
	});
});
