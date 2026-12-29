// The hourly limits of in-game bans count what the actor did in game only:
// their bans on the website never stop them on a server.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { BanModel, GameEventModel, IpBanModel, mongoose } from "@hype/db";
import {
	ADMIN_BANS_PER_ACTOR_PER_HOUR,
	ADMIN_FRESH_ACTOR_SERVER_BANS_PER_HOUR,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { createSimServer, type SimServer } from "../testing/sim";
import {
	banPayload,
	heartbeat,
	MOD,
	OTHER,
	PLAYER,
	resetServerAdmin,
	resultOf,
	setSiteRole,
	setupServerAdmin,
	staffed,
	userIdOf,
} from "./testing";

const HOUR_MS = 3_600_000;

let app: App;
beforeAll(async () => {
	app = await setupServerAdmin();
}, 120_000);
beforeEach(resetServerAdmin);

const send = async (
	sim: SimServer,
	type: string,
	payload: Record<string, unknown>
) => {
	const row = sim.emit(type, MOD, payload);
	return resultOf(sim, await sim.flush(), row);
};

const upToLimit = <T>(make: (i: number) => T): T[] =>
	Array.from({ length: ADMIN_BANS_PER_ACTOR_PER_HOUR }, (_, i) => make(i));

const ipBan = (ip: string) => ({
	ip,
	minutes: 60,
	name: "Mod",
	reason: "Ban evasion",
});

/** `count` in-game bans by `steamId` (as many as an hour allows), all `ago` ms old. */
async function bannedInGame(
	sim: SimServer,
	ago: number,
	steamId = MOD,
	count = ADMIN_BANS_PER_ACTOR_PER_HOUR
): Promise<void> {
	const at = new Date(Date.now() - ago);
	const userId = await userIdOf(MOD);
	await GameEventModel.insertMany(
		Array.from({ length: count }, (_, i) => ({
			class: "admin",
			eventId: `earlier:${i}`,
			expiresAt: new Date(Date.now() + HOUR_MS),
			installId: "earlier",
			occurredAt: at,
			payloadHash: "x",
			receivedAt: at,
			seq: i,
			serverId: new mongoose.Types.ObjectId(sim.serverId),
			status: "applied" as const,
			steamId,
			type: "admin.ban",
			userId,
		}))
	);
}

describe("the hourly limit of in-game bans", () => {
	test("bans set on the website do not count", async () => {
		const sim = await staffed(app);
		const bannedById = await userIdOf(MOD);
		await BanModel.insertMany(
			upToLimit(() => ({
				bannedById,
				createdAt: new Date(),
				permanent: true,
				reason: "Scamming",
				steamId: OTHER,
			}))
		);
		expect((await send(sim, "admin.ban", banPayload())).status).toBe("applied");
		expect(await BanModel.countDocuments({ steamId: PLAYER })).toBe(1);
	});

	test("in-game bans of the last hour do, older ones do not", async () => {
		const sim = await staffed(app);
		await bannedInGame(sim, HOUR_MS + 60_000);
		expect((await send(sim, "admin.ban", banPayload())).status).toBe("applied");
		await GameEventModel.deleteMany({ installId: "earlier" });
		await bannedInGame(sim, HOUR_MS / 2);
		expect(await send(sim, "admin.ban", banPayload())).toMatchObject({
			code: "RATE_LIMITED",
			message: "Too many in-game bans by this actor",
			status: "rejected",
		});
		expect(await BanModel.countDocuments({ steamId: PLAYER })).toBe(1);
	});

	test("someone who just joined bans only while the server has few in-game bans", async () => {
		const sim = await createSimServer(app);
		await heartbeat(sim, 4);
		sim.connect(MOD, "Mod");
		sim.connect(PLAYER, "Victim");
		await sim.flush();
		await setSiteRole(MOD, "mod");
		await bannedInGame(
			sim,
			HOUR_MS / 2,
			OTHER,
			ADMIN_FRESH_ACTOR_SERVER_BANS_PER_HOUR
		);
		expect(await send(sim, "admin.ban", banPayload())).toMatchObject({
			code: "ACTOR_NOT_ESTABLISHED",
			status: "rejected",
		});
		await GameEventModel.deleteOne({ eventId: "earlier:0" });
		expect((await send(sim, "admin.ban", banPayload())).status).toBe("applied");
	});

	test("IP bans: the ones set on the website do not count, in-game ones do", async () => {
		const sim = await staffed(app);
		const bannedById = await userIdOf(MOD);
		const earlier = (source: "game" | "staff") =>
			IpBanModel.insertMany(
				upToLimit((i) => ({
					bannedById,
					createdAt: new Date(),
					expiresAt: new Date(Date.now() + HOUR_MS),
					ip: `192.0.2.${100 + i}`,
					reason: "Ban evasion",
					source,
				}))
			);
		await earlier("staff");
		const first = await send(sim, "admin.ip.ban", ipBan("192.0.2.10"));
		expect(first.status).toBe("applied");
		await earlier("game");
		const next = await send(sim, "admin.ip.ban", ipBan("192.0.2.11"));
		expect(next).toMatchObject({
			code: "RATE_LIMITED",
			message: "Too many IP bans by this actor",
			status: "rejected",
		});
	});
});
