// Strikes given in game (`admin.strike`, #221): the count in the answer, the
// refusals, one strike per incident, and the permanent ban of the third.
import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { BanModel, NotificationModel, StrikeModel } from "@hype/db";

import type { App } from "../../../app";
import { getActiveBan } from "../../core/bans";
import {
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
}, 60_000);
afterEach(resetServerAdmin);

const payload = (target = PLAYER) => ({
	name: "Mod",
	reason: "Spawn camping",
	targetName: "Victim",
	targetSteamId: target,
});

/** Earlier strikes, old enough for the 10-minute rule. */
async function earlier(count: number): Promise<void> {
	const [userId, givenById] = await Promise.all([
		userIdOf(PLAYER),
		userIdOf(MOD),
	]);
	await StrikeModel.create(
		Array.from({ length: count }, (_, i) => ({
			createdAt: new Date(Date.now() - (i + 1) * 86_400_000),
			givenById,
			reason: "Earlier",
			source: "website" as const,
			steamId: PLAYER,
			userId,
		}))
	);
}

describe("admin.strike", () => {
	test("counts the strike and answers with the number", async () => {
		const sim = await staffed(app);
		const row = sim.emit("admin.strike", MOD, payload());
		const r = resultOf(sim, await sim.flush(), row);
		expect(r.status).toBe("applied");
		expect(r.result).toMatchObject({
			active: 1,
			banned: false,
			limit: 3,
			waiting: false,
		});
		const strike = await StrikeModel.findOne({ steamId: PLAYER }).lean();
		expect(strike).toMatchObject({
			reason: "Spawn camping",
			serverName: "Titan.TF | Upward",
			source: "game",
		});
		expect(await BanModel.countDocuments({ steamId: PLAYER })).toBe(0);
		expect(
			await NotificationModel.countDocuments({
				recipientId: await userIdOf(PLAYER),
				type: "strike.given",
			})
		).toBe(1);
	});

	test("a second strike for the same moment is refused", async () => {
		const sim = await staffed(app);
		sim.emit("admin.strike", MOD, payload());
		await sim.flush();
		const row = sim.emit("admin.strike", MOD, payload());
		expect(resultOf(sim, await sim.flush(), row)).toMatchObject({
			code: "STRIKE_TOO_SOON",
			status: "rejected",
		});
		expect(await StrikeModel.countDocuments({ steamId: PLAYER })).toBe(1);
	});

	test("the third bans for good, past the 7-day cap of in-game bans", async () => {
		const sim = await staffed(app);
		await earlier(2);
		const row = sim.emit("admin.strike", MOD, payload());
		const r = resultOf(sim, await sim.flush(), row);
		expect(r.result).toMatchObject({ active: 3, banned: true });
		expect(await getActiveBan(PLAYER)).toMatchObject({ permanent: true });
	});

	test("refuses yourself, the owner, other staff and a player who was not here", async () => {
		const sim = await staffed(app);
		const self = sim.emit("admin.strike", MOD, payload(MOD));
		const away = sim.emit("admin.strike", MOD, payload(OTHER));
		let flush = await sim.flush();
		expect(resultOf(sim, flush, self).code).toBe("SELF");
		expect(resultOf(sim, flush, away).code).toBe("NOT_PRESENT");
		for (const role of ["root", "mod"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one role after the other on the same player
			await setSiteRole(PLAYER, role);
			const row = sim.emit("admin.strike", MOD, payload());
			flush = await sim.flush();
			expect(resultOf(sim, flush, row).code).toBe("TARGET_IMMUNE");
		}
		await setSiteRole(PLAYER, "user");
		const byPlayer = sim.emit("admin.strike", PLAYER, payload(MOD));
		flush = await sim.flush();
		expect(resultOf(sim, flush, byPlayer).code).toBe("FORBIDDEN");
		expect(await StrikeModel.countDocuments({})).toBe(0);
	});
});
