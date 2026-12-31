// The hourly loot caps count the hour a pickup happened in, not the hour it
// arrived: what players found while the API was away comes in at once, and none
// of it may be refused for that. A real burst is still limited, but one player
// alone can pick up a whole supply drop (#5311).
import { describe, expect, test } from "bun:test";
import { GameInstallModel } from "@hype/db";

import type { SimServer } from "../testing/sim";
import { A, setupEconomyTests, simServer } from "./economy.fixtures";

setupEconomyTests();

const MINUTE = 60;
const VIAL = { kind: "xpVial", source: "drop" };
const GEMS = { kind: "gems", source: "supplyDrop" };
const BADGE = { kind: "xpBadge", source: "supplyDrop" };
const CRUMPKIN = { kind: "crumpkin", source: "supplyDrop" };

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

describe("a whole supply drop picked up by one player", () => {
	test("101 pickups in one minute are all paid, a flood is still refused", async () => {
		const { now, sim } = await afterOutage();
		// All in the same minute of the clock, the one before this one.
		const occurredAt = now - (now % MINUTE) - MINUTE;
		const pickUp = async (payloads: Record<string, string>[]) => {
			const rows = payloads.map((payload) =>
				sim.emit("economy.loot", A, payload, { occurredAt })
			);
			const { results } = await sim.flush({ split: 50 });
			return rows.map((r) => results.get(sim.eventId(r.seq)));
		};
		const times = (count: number, payload: Record<string, string>) =>
			Array.from({ length: count }, () => payload);

		const drop = await pickUp([
			...times(80, GEMS),
			...times(20, BADGE),
			{ kind: "xpVial", source: "supplyDrop" },
		]);
		expect(drop.map((r) => r?.status)).toEqual(
			Array.from({ length: 101 }, () => "applied")
		);

		// 19 more fill the minute (120), the two after that are too many.
		const more = await pickUp(times(21, CRUMPKIN));
		expect(more.slice(0, 19).map((r) => r?.status)).toEqual(
			Array.from({ length: 19 }, () => "applied")
		);
		for (const refused of more.slice(19)) {
			expect(refused).toMatchObject({
				code: "RATE_LIMITED",
				status: "rejected",
			});
		}
	}, 60_000);
});
