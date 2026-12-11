/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { nextMinBid } from "./auction-rules";
import {
	bidTower,
	nextRung,
	TOWER,
	towerBlocks,
	towerLabel,
	towerSummary,
} from "./bid-tower";

describe("bid tower numbers", () => {
	test("start, two rivals, you, then the next bid", () => {
		const rungs = bidTower(1000);
		expect(rungs.map((r) => r.kind)).toEqual([
			"start",
			"rival",
			"rival",
			"you",
			"next",
		]);
		expect(rungs.map((r) => r.amount)).toEqual([1000, 1050, 1103, 1159, 1217]);
		expect(rungs.map((r) => r.bidder)).toEqual([null, 2, 3, null, null]);
	});

	test("every rung is the smallest bid the rules take", () => {
		const rungs = bidTower(1000, 4);
		for (let i = 1; i < rungs.length; i += 1) {
			const before = rungs[i - 1]?.amount ?? 0;
			expect(rungs[i]?.amount).toBe(
				nextMinBid({ buyout: null, currentBid: before, startPrice: 1000 })
			);
		}
	});

	test("small prices still step by 10 cents", () => {
		expect(nextRung(50)).toBe(60);
	});

	test("labels say who bid and where the credits are", () => {
		const labels = bidTower(1000).map(towerLabel);
		expect(labels[0]).toEqual({ note: "$10.00", title: "Start price" });
		expect(labels[1]).toEqual({
			note: "Outbid, got it back",
			title: "Bidder 2, $10.50",
		});
		expect(labels[3]).toEqual({
			note: "Held from your balance",
			title: "You lead, $11.59",
		});
		expect(labels[4]).toEqual({ note: "$12.17 or more", title: "Next bid" });
		expect(towerSummary(bidTower(1000))).toStartWith(
			"Start price: $10.00. Bidder 2, $10.50: Outbid, got it back."
		);
	});
});

describe("bid tower shape", () => {
	const blocks = towerBlocks(5);

	test("the base is taller, every block above is narrower", () => {
		expect(blocks[0]?.height).toBe(TOWER.baseHeight);
		for (let i = 1; i < blocks.length; i += 1) {
			expect(blocks[i]?.height).toBe(TOWER.blockHeight);
			expect(blocks[i]?.width ?? 0).toBeLessThan(blocks[i - 1]?.width ?? 0);
		}
	});

	test("blocks stack with a gap and stay centred and on the drawing", () => {
		expect((blocks[0]?.y ?? 0) + (blocks[0]?.height ?? 0)).toBe(TOWER.floorY);
		for (let i = 1; i < blocks.length; i += 1) {
			const below = blocks[i - 1];
			const block = blocks[i];
			expect((block?.y ?? 0) + (block?.height ?? 0)).toBe(
				(below?.y ?? 0) - TOWER.gap
			);
			expect((block?.x ?? 0) + (block?.width ?? 0) / 2).toBe(TOWER.centreX);
		}
		expect(blocks.at(-1)?.y ?? -1).toBeGreaterThan(0);
	});

	test("a label tip sits at the right edge, half way up", () => {
		const top = blocks.at(-1);
		expect(top?.tipX).toBe((top?.x ?? 0) + (top?.width ?? 0));
		expect(top?.tipY).toBe((top?.y ?? 0) + (top?.height ?? 0) / 2);
	});
});
