// What is stored when two people have the same settings open.
import { expect, test } from "bun:test";

import {
	DAILY_SALE_DEFAULTS,
	type DailySaleSettings,
	dailySaleSettingsSchema,
} from "@hype/contracts/daily-sales";
import {
	SUPPLY_DROP_DEFAULTS,
	type SupplyDropSettings,
	supplyDropSettingsSchema,
} from "@hype/contracts/supply-drop";

import { mergeSettings } from "./settings-conflict";

const seen = DAILY_SALE_DEFAULTS;
const nowText = (path: string, value: unknown) => `${path} is now ${value}`;
const merge = (
	stored: Partial<DailySaleSettings>,
	sent: Partial<DailySaleSettings>,
	from: DailySaleSettings = seen
) =>
	mergeSettings<DailySaleSettings>({
		contract: dailySaleSettingsSchema,
		nowText,
		seen: from,
		sent: { ...seen, ...sent },
		stored: { ...seen, ...stored },
	});

const refusalOf = (run: () => unknown): unknown => {
	try {
		return run();
	} catch (error) {
		return error;
	}
};

test("different settings by two people both stay", () => {
	expect(merge({ count: 10 }, { maxPercent: 30 })).toEqual({
		...seen,
		count: 10,
		maxPercent: 30,
	});
});

test("a setting somebody else changed is refused, with what it is now", () => {
	const error = refusalOf(() => merge({ count: 10 }, { count: 8 }));
	expect(error).toMatchObject({
		code: "CHANGED_MEANWHILE",
		details: { stored: { ...seen, count: 10 } },
		status: 409,
	});
	expect((error as Error).message).toContain("count is now 10");
	// The form then starts from the stored settings.
	expect(merge({ count: 10 }, { count: 8 }, { ...seen, count: 10 }).count).toBe(
		8
	);
});

test("both set the same value: nothing to refuse", () => {
	expect(merge({ count: 10 }, { count: 10 }).count).toBe(10);
});

test("a range made of two people's halves must fit", () => {
	const error = refusalOf(() => merge({ minPercent: 30 }, { maxPercent: 20 }));
	expect(error).toMatchObject({ code: "CHANGED_MEANWHILE", status: 409 });
	expect((error as Error).message).toContain("cannot be larger");
});

test("an older page that does not say what it saw saves all it sends", () => {
	const sent = { ...seen, count: 8 };
	expect(
		mergeSettings<DailySaleSettings>({
			contract: dailySaleSettingsSchema,
			nowText,
			seen: undefined,
			sent,
			stored: { ...seen, count: 10, enabled: false },
		})
	).toEqual(sent);
});

test("the settings of one rarity are single settings too", () => {
	const drop = SUPPLY_DROP_DEFAULTS;
	const rare = (over: Partial<SupplyDropSettings["rarities"]["Rare"]>) => ({
		...drop,
		rarities: { ...drop.rarities, Rare: { ...drop.rarities.Rare, ...over } },
	});
	const merged = mergeSettings<SupplyDropSettings>({
		contract: supplyDropSettingsSchema,
		nowText,
		seen: drop,
		sent: rare({ stock: 3 }),
		stored: rare({ gemFloor: 700 }),
	});
	expect(merged).toEqual(rare({ gemFloor: 700, stock: 3 }));
});
