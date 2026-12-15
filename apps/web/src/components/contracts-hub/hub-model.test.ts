import { describe, expect, test } from "bun:test";

import { DAY, HOUR, MINUTE } from "@hype/contracts/contract-time";
import {
	displayState,
	endingSoonest,
	endsAtMs,
	fractionDone,
	kindCounts,
	matchesFilter,
	openCount,
	readyIds,
	sortContracts,
} from "./hub-model";
import { claim, drop, pin, play, report } from "./sample-actions";
import { sampleHub } from "./sample-hub";

const NOW = Date.UTC(2026, 10, 30, 15, 0, 0);
const hub = sampleHub(NOW, "busy");
const byId = (id: string, from = hub) => {
	const found = from.contracts.find((c) => c.id === id);
	if (!found) {
		throw new Error(`no sample contract ${id}`);
	}
	return found;
};

describe("displayState", () => {
	test("follows the server status", () => {
		expect(displayState(byId("job-cart"), NOW)).toBe("active");
		expect(displayState(byId("job-medic"), NOW)).toBe("ready");
		expect(displayState(byId("class-decade"), NOW)).toBe("locked");
		expect(displayState(byId("done-supply"), NOW)).toBe("claimed");
		expect(displayState(byId("done-late"), NOW)).toBe("ended");
	});

	test("the clock turns a running contract late, then ended", () => {
		const cart = byId("job-cart");
		expect(displayState(cart, NOW + DAY + 22 * HOUR)).toBe("late");
		expect(displayState(cart, NOW + 3 * DAY + 22 * HOUR)).toBe("ended");
		expect(displayState(byId("job-scrap"), NOW)).toBe("late");
	});

	test("a side contract has no grace: it ends with its timer", () => {
		const side = byId("side-point");
		expect(displayState(side, NOW + 7 * MINUTE)).toBe("active");
		expect(displayState(side, NOW + 8 * MINUTE)).toBe("ended");
	});

	test("an offer leaves the board when it runs out", () => {
		const [offer] = sampleHub(NOW, "signed-out").contracts;
		expect(offer && displayState(offer, NOW)).toBe("offered");
		expect(offer && displayState(offer, NOW + 15 * HOUR)).toBe("ended");
	});
});

describe("fractionDone", () => {
	test("every task weighs the same", () => {
		// 1,240/2,000 + 30/30 + 1/6, not 1,271/2,036.
		expect(fractionDone(byId("job-cart"))).toBeCloseTo(
			(0.62 + 1 + 1 / 6) / 3,
			5
		);
	});

	test("a score contract is score over goal", () => {
		expect(fractionDone(byId("class-giant"))).toBeCloseTo(0.37, 5);
	});
});

describe("endsAtMs", () => {
	test("deadline while running, end of grace once late, no clock once ready", () => {
		expect(endsAtMs(byId("job-cart"), "active")).toBe(NOW + DAY + 22 * HOUR);
		expect(endsAtMs(byId("job-scrap"), "late")).toBe(NOW + 45 * HOUR);
		// A finished contract waits for its claim and is never charged (hub-model.ts).
		expect(endsAtMs(byId("job-medic"), "ready")).toBeNull();
		expect(endsAtMs(byId("quest-medics"), "active")).toBeNull();
	});
});

describe("filters and order", () => {
	test("open, ready and done split the list", () => {
		const count = (show: "open" | "ready" | "done") =>
			hub.contracts.filter((c) => matchesFilter(c, { kind: "all", show }, NOW))
				.length;
		expect(count("open")).toBe(12);
		expect(count("ready")).toBe(1);
		expect(count("done")).toBe(4);
		expect(kindCounts(hub.contracts, "open", NOW)).toEqual({
			all: 12,
			challenge: 1,
			class: 2,
			job: 4,
			quest: 4,
			side: 1,
		});
	});

	test("pinned, ready, late, then the clock that ends first", () => {
		const open = hub.contracts.filter(
			(c) =>
				c.kind !== "quest" &&
				matchesFilter(c, { kind: "all", show: "open" }, NOW)
		);
		expect(sortContracts(open, NOW).map((c) => c.id)).toEqual([
			"job-cart",
			"job-medic",
			"job-scrap",
			"side-point",
			"job-night",
			"class-giant",
			"pack-smissmas",
			"class-decade",
		]);
	});

	test("finished ones come newest first", () => {
		const done = hub.contracts.filter((c) =>
			matchesFilter(c, { kind: "all", show: "done" }, NOW)
		);
		expect(sortContracts(done, NOW).map((c) => c.id)).toEqual([
			"done-stand",
			"done-flags",
			"done-supply",
			"done-late",
		]);
	});

	test("summary numbers", () => {
		expect(readyIds(hub.contracts, NOW)).toEqual(["job-medic"]);
		expect(endingSoonest(hub.contracts, NOW)?.contract.id).toBe("side-point");
		expect(openCount(hub.contracts, "quest", NOW)).toBe(4);
	});
});

describe("sample actions", () => {
	test("claim only takes ready contracts", () => {
		const iso = new Date(NOW).toISOString();
		const next = claim(hub, ["job-medic", "job-cart"], iso);
		expect(byId("job-medic", next)).toMatchObject({
			claimedAt: iso,
			status: "rewarded",
		});
		expect(byId("job-cart", next).status).toBe("active");
	});

	test("pin, drop and report", () => {
		expect(byId("job-night", pin(hub, "job-night", true)).pinned).toBe(true);
		expect(byId("job-night", drop(hub, "job-night")).status).toBe("abandoned");
		expect(byId("job-medic", drop(hub, "job-medic")).status).toBe("complete");
		const reported = report(report(hub, "quest-streak"), "quest-streak");
		expect(byId("quest-streak", reported)).toMatchObject({
			reportedByMe: true,
			reports: 15,
		});
	});

	test("play moves running contracts and finishes them", () => {
		let next = hub;
		for (let i = 0; i < 8; i += 1) {
			next = play(next, 1800, NOW);
		}
		// A contract waits to be claimed, a quest pays out on its own.
		expect(byId("job-cart", next).status).toBe("complete");
		expect(byId("quest-medics", next).status).toBe("rewarded");
		expect(byId("class-decade", next).status).toBe("locked");
		expect(byId("job-cart", next).playedSeconds).toBe(
			3 * 3600 + 600 + 5 * 1800
		);
	});
});
