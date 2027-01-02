// Rate windows count the minute an event happened in (#825): a plugin that
// flushes its queued events after an outage is not cut off by the per-player
// limit, while a real burst inside one minute still is.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { GameInstallModel } from "@hype/db";

import type { App } from "../../../app";
import { registerTestEvents } from "../testing/fixtures";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const A = "76561198000008251";

let app: App;

beforeAll(async () => {
	app = await setupGameTests();
	registerTestEvents();
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/** A sim whose install has been known for an hour and whose player joined 20 min ago. */
async function afterOutage(): Promise<{ sim: SimServer; start: number }> {
	const sim = await createSimServer(app);
	const now = Math.floor(Date.now() / 1000);
	await GameInstallModel.create({
		bootHistory: [
			{
				bootId: sim.state.bootId,
				firstSeenAt: new Date(),
				lastSeenAt: new Date(),
			},
		],
		firstSeenAt: new Date(Date.now() - 3_600_000),
		installId: sim.installId,
		lastBootId: sim.state.bootId,
		serverId: sim.serverId,
	});
	sim.connect(A, "A", now - 20 * 60);
	await sim.flush();
	// The start of a whole minute 15 min ago.
	return { sim, start: Math.floor((now - 15 * 60) / 60) * 60 };
}

describe("rate windows and a queued flush", () => {
	test("events queued over five minutes all apply when they arrive at once", async () => {
		const { sim, start } = await afterOutage();
		// debug.testLimited allows 2 per player and minute: 2 in each minute.
		const rows = [0, 1, 2, 3, 4].flatMap((m) =>
			[0, 1].map((k) =>
				sim.emit(
					"debug.testLimited",
					A,
					{ n: m * 2 + k },
					{ occurredAt: start + m * 60 + k }
				)
			)
		);
		const { results } = await sim.flush();
		expect(
			rows.map(
				(r): string => results.get(sim.eventId(r.seq))?.status ?? "missing"
			)
		).toEqual(rows.map(() => "applied"));
	});

	test("a burst inside one minute is still limited", async () => {
		const { sim, start } = await afterOutage();
		const rows = [0, 1, 2].map((k) =>
			sim.emit("debug.testLimited", A, { n: k }, { occurredAt: start + k })
		);
		const { results } = await sim.flush();
		const [first, second, third] = rows.map((r) =>
			results.get(sim.eventId(r.seq))
		);
		expect(first?.status).toBe("applied");
		expect(second?.status).toBe("applied");
		expect(third).toMatchObject({ code: "RATE_LIMITED", status: "rejected" });
	});
});
