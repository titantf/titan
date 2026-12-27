// The hourly loot caps count the hour a pickup happened in, not the hour it
// arrived: what players found while the API was away comes in at once, and none
// of it may be refused for that. A real burst is still limited.
import { describe, expect, test } from "bun:test";
import { GameInstallModel } from "@hype/db";

import type { SimServer } from "../testing/sim";
import { A, setupEconomyTests, simServer } from "./economy.fixtures";

setupEconomyTests();

const MINUTE = 60;
const VIAL = { kind: "xpVial", source: "drop" };

/** A server known for three hours, with a player who joined 110 minutes ago. */
async function afterOutage(): Promise<{ now: number; sim: SimServer }> {
	const sim = await simServer();
	const now = sim.now();
	await GameInstallModel.create({
		bootHistory: [
			{
				bootId: sim.state.bootId,
				firstSeenAt: new Date(),
				lastSeenAt: new Date(),
			},
		],
		firstSeenAt: new Date((now - 180 * MINUTE) * 1000),
		installId: sim.installId,
		lastBootId: sim.state.bootId,
		serverId: sim.serverId,
	});
	sim.connect(A, "A", now - 110 * MINUTE);
	await sim.flush();
	return { now, sim };
}

describe("hourly loot caps after an outage", () => {
	test("loot of a longer time that arrives at once is all paid", async () => {
		const { now, sim } = await afterOutage();
		// 8 vials, 12 minutes apart: never more than 5 in one hour (the cap is 6).
		const rows = Array.from({ length: 8 }, (_, i) =>
			sim.emit("economy.loot", A, VIAL, {
				occurredAt: now - (100 - i * 12) * MINUTE,
			})
		);
		const { results } = await sim.flush();
		expect(rows.map((r) => results.get(sim.eventId(r.seq))?.status)).toEqual(
			rows.map(() => "applied")
		);
	});

	test("more than the cap inside one hour is still refused", async () => {
		const { now, sim } = await afterOutage();
		const rows = Array.from({ length: 7 }, (_, i) =>
			sim.emit("economy.loot", A, VIAL, {
				occurredAt: now - (100 - i * 5) * MINUTE,
			})
		);
		const { results } = await sim.flush();
		const answers = rows.map((r) => results.get(sim.eventId(r.seq)));
		expect(answers.slice(0, 6).map((r) => r?.status)).toEqual(
			Array.from({ length: 6 }, () => "applied")
		);
		expect(answers[6]).toMatchObject({ code: "LOOT_CAP", status: "rejected" });
	});
});
