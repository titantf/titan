// What a stolen server token can do in a staff member's name: an in-game ban
// needs the server's `admin` capability and an established session of the actor
// (one ban for someone who just joined, #5086), and an unban only lifts own bans.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { BanModel, GameServerModel, UserModel } from "@hype/db";

import type { App } from "../../../app";
import { createSimServer } from "../testing/sim";
import {
	banPayload as ban,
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

let app: App;
beforeAll(async () => {
	app = await setupServerAdmin();
}, 120_000);
beforeEach(resetServerAdmin);

describe("forged staff actors (a compromised token)", () => {
	/** A staff member whose session started in the same breath as what they do. */
	async function justJoined() {
		const sim = await createSimServer(app);
		await heartbeat(sim, 4);
		sim.connect(MOD, "Mod");
		sim.connect(PLAYER, "Victim");
		sim.connect(OTHER, "Other");
		await sim.flush();
		await setSiteRole(MOD, "admin");
		return sim;
	}
	const refused = { code: "ACTOR_NOT_ESTABLISHED", status: "rejected" };

	test("a freshly started actor session can give one ban, not a second (#5086)", async () => {
		const sim = await justJoined();
		const first = sim.emit("admin.ban", MOD, ban(PLAYER, 0));
		expect(resultOf(sim, await sim.flush(), first).status).toBe("applied");
		const second = sim.emit("admin.ban", MOD, ban(OTHER, 0));
		expect(resultOf(sim, await sim.flush(), second)).toMatchObject(refused);
		const bans = await BanModel.find().lean();
		expect(bans.map((b) => b.steamId)).toEqual([PLAYER]);
	});

	test("a freshly started actor session can not ban an address or give a strike", async () => {
		const sim = await justJoined();
		const withIp = sim.emit("admin.ban", MOD, ban(PLAYER, 0, { withIp: true }));
		expect(resultOf(sim, await sim.flush(), withIp)).toMatchObject(refused);
		const strike = sim.emit("admin.strike", MOD, {
			name: "Mod",
			reason: "Cheating",
			targetName: "Victim",
			targetSteamId: PLAYER,
		});
		expect(resultOf(sim, await sim.flush(), strike)).toMatchObject(refused);
		expect(await BanModel.countDocuments()).toBe(0);
	});

	test("a server without the `admin` capability can not ban", async () => {
		// Like a live server: official, with a list of its own that leaves `admin` out.
		const sim = await createSimServer(app);
		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ $set: { capabilities: ["session", "progress", "settings"] } }
		);
		sim.connect(MOD, "Mod", sim.now() - 150);
		await heartbeat(sim, 4);
		sim.connect(PLAYER, "Victim");
		await sim.flush();
		await setSiteRole(MOD, "mod");
		const row = sim.emit("admin.ban", MOD, ban());
		expect(resultOf(sim, await sim.flush(), row)).toMatchObject({
			code: "FORBIDDEN_TYPE",
			status: "rejected",
		});
		expect(await BanModel.countDocuments()).toBe(0);
	});

	test("in-game unban only lifts the actor's own bans", async () => {
		const sim = await staffed(app);
		const victimId = await userIdOf(PLAYER);
		await BanModel.create({
			bannedById: victimId,
			createdAt: new Date(),
			lengthSeconds: 0,
			permanent: true,
			reason: "Website ban",
			steamId: PLAYER,
			userId: victimId,
		});
		await UserModel.updateOne(
			{ steamId: PLAYER },
			{ $set: { banExpires: null, banned: true } }
		);
		await setSiteRole(MOD, "admin");
		const row = sim.emit("admin.unban", MOD, { targetSteamId: PLAYER });
		const flush = await sim.flush();
		expect(resultOf(sim, flush, row)).toMatchObject({
			code: "WEB_UNBAN_REQUIRED",
			status: "rejected",
		});
		expect((await UserModel.findOne({ steamId: PLAYER }).lean())?.banned).toBe(
			true
		);
	});
});
