import { describe, expect, test } from "bun:test";

import { OPERATING_COSTS, totalSgd } from "./operating-costs";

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
		expect(totalSgd(1)).toBeCloseTo(57.52, 2);
		expect(totalSgd(12)).toBeCloseTo(totalSgd(1) * 12, 6);
	});
});
