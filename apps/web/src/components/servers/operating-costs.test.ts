import { describe, expect, test } from "bun:test";
import type { ServerCostsResponse } from "@hype/contracts/servers";

import {
	costRows,
	OPERATING_COSTS,
	totalLabel,
	totalSgd,
} from "./operating-costs";

const live = { available: true, forecastCents: 100_070 } as ServerCostsResponse;

describe("operating costs", () => {
	test("lists only the providers Titan pays today", () => {
		const providers = OPERATING_COSTS.map((row) => row.provider);
		for (const gone of ["Contabo", "LeaseWeb", "OVH", "DigitalOcean"]) {
			expect(providers).not.toContain(gone);
		}
		expect(providers).toContain("Hetzner Cloud");
	});

	test("totals every currency in SGD", () => {
		// 38.13 EUR + 1.42 USD + 1.80 SGD at the stated rates.
		const rows = costRows(undefined);
		expect(totalSgd(rows, 1)).toBeCloseTo(57.52, 2);
		expect(totalSgd(rows, 12)).toBeCloseTo(totalSgd(rows, 1) * 12, 6);
	});

	test("uses the live game server cost, never a typed-in 0", () => {
		const servers = (costs?: ServerCostsResponse) =>
			costRows(costs).find((row) => row.service === "Game servers")?.monthly;
		expect(servers(live)).toBe(1000.7);
		expect(servers()).toBeNull();
		expect(servers({ ...live, available: false })).toBeNull();
		// 57.52 SGD + 1,000.70 USD.
		expect(totalSgd(costRows(live), 1)).toBeCloseTo(1348.19, 2);
	});

	test("does not call a sum without the game servers the total", () => {
		expect(totalLabel(costRows(live))).toBe("Total");
		for (const costs of [undefined, { ...live, available: false }]) {
			expect(totalLabel(costRows(costs))).toBe(
				"Total without the game servers"
			);
		}
	});
});
