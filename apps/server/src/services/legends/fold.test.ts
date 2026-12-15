import { describe, expect, test } from "bun:test";

import { mongoose } from "@hype/db";

import { applyLegendRows, type LegendFoldRow } from "./fold";

const row = (delta: number, steamId: string | null = null): LegendFoldRow => ({
	_id: new mongoose.Types.ObjectId(),
	delta,
	steamId,
	userId: null,
});

const fresh = { beatenAt: null, damage: 0, maxHealth: 1000 };

describe("applyLegendRows", () => {
	test("adds damage in order and stops at the final blow", () => {
		const blow = row(300, "76561198000000002");
		const late = row(50, "76561198000000003");
		const out = applyLegendRows({ ...fresh, damage: 600 }, [
			row(100, "76561198000000001"),
			blow,
			late,
		]);
		expect(out.damage).toBe(1000);
		expect(out.beaten?.row).toBe(blow);
	});

	test("a heal never lifts the pool above full", () => {
		const out = applyLegendRows({ ...fresh, damage: 10 }, [row(-50), row(5)]);
		expect(out).toEqual({ beaten: null, damage: 5 });
	});

	test("damage below the pool leaves the legend standing", () => {
		const out = applyLegendRows(fresh, [row(999, "76561198000000001")]);
		expect(out).toEqual({ beaten: null, damage: 999 });
	});

	test("nothing changes a beaten legend", () => {
		const beatenAt = new Date("2026-12-20T00:00:00Z");
		const out = applyLegendRows({ beatenAt, damage: 1000, maxHealth: 1000 }, [
			row(-200),
		]);
		expect(out).toEqual({ beaten: null, damage: 1000 });
	});
});
