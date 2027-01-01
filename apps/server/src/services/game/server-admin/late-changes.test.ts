// An unban that waited in the queue of a server that was offline lifts what was
// there when staff gave it, never a ban they gave after it. A ban that waited
// there counts, also when the website closed the session of its giver meanwhile.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	BanModel,
	GameEventModel,
	GamePresenceModel,
	IpBanModel,
	UserModel,
} from "@hype/db";

import type { App } from "../../../app";
import type { SimServer } from "../testing/sim";
import {
	banPayload,
	MOD,
	PLAYER,
	resetServerAdmin,
	resultOf,
	setSiteRole,
	setupServerAdmin,
	staffed,
	userIdOf,
} from "./testing";

const IP = "203.0.113.9";
const MINUTE_MS = 60_000;

let app: App;

beforeAll(async () => {
	app = await setupServerAdmin();
}, 120_000);

beforeEach(async () => {
	await resetServerAdmin();
	await IpBanModel.deleteMany({});
});

/** An unban staff gave 20 seconds ago, which comes in only now. */
async function lateUnban(
	sim: SimServer,
	type: "admin.ip.unban" | "admin.unban",
	payload: Record<string, unknown>
) {
	const row = sim.emit(type, MOD, payload, { occurredAt: sim.now() - 20 });
	return resultOf(sim, await sim.flush(), row);
}

describe("a ban from 5 minutes ago, of a giver whose session is closed (#6804)", () => {
	/** The giver joined `minutes` ago and left the website's sight after that. */
	async function closedSession(minutes: number, endedBy: "event" | "sweep") {
		const sim = await staffed(app);
		const ago = (m: number) => new Date(Date.now() - m * MINUTE_MS);
		const endedAt = ago(endedBy === "sweep" ? minutes - 0.5 : 1);
		await GamePresenceModel.updateOne(
			{ steamId: MOD },
			{
				$set: {
					endedAt,
					endedBy,
					lastSeenAt: endedAt,
					startedAt: ago(minutes),
				},
			}
		);
		await GamePresenceModel.updateOne(
			{ steamId: PLAYER },
			{ $set: { startedAt: ago(30) } }
		);
		// What the server sent before the ban is older than the ban.
		await GameEventModel.updateMany({}, { $set: { occurredAt: ago(minutes) } });
		return async (type: string, payload: Record<string, unknown>) => {
			const row = sim.emit(type, MOD, payload, {
				occurredAt: sim.now() - 5 * 60,
			});
			return resultOf(sim, await sim.flush(), row);
		};
	}

	test.each(["sweep", "event"] as const)("counts, closed by %s", async (by) => {
		const send = await closedSession(30, by);
		expect((await send("admin.ban", banPayload())).status).toBe("applied");
		expect(await BanModel.distinct("steamId")).toEqual([PLAYER]);
	});

	test("the giver had only just joined: one ban, no address", async () => {
		const send = await closedSession(6, "sweep");
		const refused = { code: "ACTOR_NOT_ESTABLISHED", status: "rejected" };
		const withIp = banPayload(PLAYER, 60, { withIp: true });
		expect(await send("admin.ban", withIp)).toMatchObject(refused);
		expect((await send("admin.ban", banPayload())).status).toBe("applied");
		expect(await send("admin.ban", banPayload())).toMatchObject(refused);
		expect(await BanModel.countDocuments()).toBe(1);
	});
});

describe("a late unban", () => {
	test("leaves a ban the same staff member gave after it", async () => {
		const sim = await staffed(app);
		await setSiteRole(MOD, "admin");
		const bannedById = await userIdOf(MOD);
		const give = (reason: string, createdAt: Date) =>
			BanModel.create({
				bannedById,
				createdAt,
				expiresAt: new Date(Date.now() + 60 * MINUTE_MS),
				lengthSeconds: 3600,
				permanent: false,
				reason,
				steamId: PLAYER,
			});
		await give("Older", new Date(Date.now() - 5 * MINUTE_MS));
		await give("Newer", new Date());
		await UserModel.updateOne({ steamId: PLAYER }, { $set: { banned: true } });

		const unban = () =>
			lateUnban(sim, "admin.unban", { targetSteamId: PLAYER });
		expect(await unban()).toMatchObject({
			result: { revoked: 1 },
			status: "applied",
		});
		const active = { revokedAt: { $exists: false }, steamId: PLAYER };
		expect(await BanModel.distinct("reason", active)).toEqual(["Newer"]);
		expect(await UserModel.findOne({ steamId: PLAYER }).lean()).toMatchObject({
			banned: true,
			banReason: "Newer",
		});
		expect(await unban()).toMatchObject({ status: "rejected" });
		expect(await BanModel.countDocuments(active)).toBe(1);
	});

	test("leaves a newer ban of the same address", async () => {
		const sim = await staffed(app);
		await setSiteRole(MOD, "admin");
		const bannedById = await userIdOf(MOD);
		await IpBanModel.create({
			bannedById,
			createdAt: new Date(),
			expiresAt: new Date(Date.now() + 60 * MINUTE_MS),
			ip: IP,
			reason: "Newer",
			source: "staff",
		});
		expect(await lateUnban(sim, "admin.ip.unban", { ip: IP })).toMatchObject({
			code: "NOT_BANNED",
			status: "rejected",
		});
		expect(
			await IpBanModel.countDocuments({ revokedAt: { $exists: false } })
		).toBe(1);
	});
});
