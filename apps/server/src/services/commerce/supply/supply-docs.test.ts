// The player docs page of the Supply Store quotes the server's rules: this
// pins the numbers, so the page and the code change together.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	SUPPLY_DROP_DEFAULTS,
	SUPPLY_DROP_NO_REPEAT_DAYS,
} from "@hype/contracts/supply-drop";
import {
	SUPPLY_LINGER_MS,
	SUPPLY_MAX_DELIVERY_HOURS,
	SUPPLY_MIN_DELIVERY_HOURS,
	SUPPLY_PREVIEW_MS,
} from "@hype/contracts/supply-limits";

import { supplyDailyDrop } from "../../../jobs/supply-daily-drop";
import { supplyDelivery } from "../../../jobs/supply-delivery";
import { SELL_RATE } from "../../inventory/catalog";
import { SELL_GEM_CREDIT_CENTS } from "../constants";
import { cleanGems, STOCK_DELIVERY_DAYS } from "./delivery-times";

const page = readFileSync(
	join(
		import.meta.dir,
		"../../../../../fumadocs/content/docs/economy/supply-store.mdx"
	),
	"utf8"
);
const DAY = 86_400_000;

describe("docs: economy/supply-store.mdx", () => {
	test("preview and linger windows", () => {
		expect(page).toContain(`${SUPPLY_PREVIEW_MS / DAY} days before it opens`);
		expect(page).toContain(`stays for ${SUPPLY_LINGER_MS / DAY} day `);
	});

	test("delivery: the longest time and how often the job runs", () => {
		expect(page).toContain(
			`${SUPPLY_MAX_DELIVERY_HOURS} hours (${SUPPLY_MAX_DELIVERY_HOURS / 24} days)`
		);
		expect(supplyDelivery.schedule).toBe("* * * * *");
		expect(page).toContain("within about a minute of its delivery time");
	});

	test("delivery: the shortest time and the days by rarity", () => {
		const { rarities } = SUPPLY_DROP_DEFAULTS;
		const days = (n: number) => (n === 1 ? "1 day" : `${n} days`);
		expect(page).toContain(
			`| Shortest delivery time | ${SUPPLY_MIN_DELIVERY_HOURS} hours (${days(SUPPLY_MIN_DELIVERY_HOURS / 24)}) |`
		);
		expect(page).not.toContain("Arrives at once");
		expect(page).toContain(
			`| Always in stock | ${days(STOCK_DELIVERY_DAYS)} |`
		);
		for (const quality of ["Uncommon", "Rare", "Epic"] as const) {
			expect(rarities[quality].deliveryDays).toBe(rarities.Epic.deliveryDays);
		}
		expect(page).toContain(
			`| Daily drop, Uncommon to Epic | ${days(rarities.Epic.deliveryDays)} |`
		);
		expect(page).toContain(
			`| Daily drop, Legendary | ${days(rarities.Legendary.deliveryDays)} |`
		);
		expect(page).toContain(
			`| Daily drop, Mythic | ${days(rarities.Mythic.deliveryDays)} |`
		);
		for (const quality of ["Divine", "Lost"] as const) {
			expect(rarities[quality].deliveryDays).toBe(rarities.Holy.deliveryDays);
		}
		expect(page).toContain(
			`| Daily drop, Holy and rarer | ${days(rarities.Holy.deliveryDays)} |`
		);
		expect(page).toContain("| Bundle | As long as its slowest item |");
	});

	test("gem prices of the rarest drops", () => {
		const { rarities } = SUPPLY_DROP_DEFAULTS;
		const gems = (n: number | null) => (n ?? 0).toLocaleString("en-US");
		expect(rarities.Epic.gemFloor).toBeNull();
		expect(page).toContain("A Legendary or rarer drop item costs gems");
		expect(page).toContain(
			`${SELL_GEM_CREDIT_CENTS} cents of credits per gem, rounded up to its first two digits (41,153 becomes ${gems(cleanGems(41_153))})`
		);
		expect(page).toContain(
			`${gems(rarities.Legendary.gemFloor)} gems for Legendary, ${gems(rarities.Mythic.gemFloor)} for Mythic, ${gems(rarities.Holy.gemFloor)} for Holy and\n  ${gems(rarities.Divine.gemFloor)} for Divine and rarer`
		);
		expect(rarities.Lost.gemFloor).toBe(rarities.Divine.gemFloor);
	});

	test("buy-back of supply goods", () => {
		expect(page).toContain(`at most ${SELL_RATE * 100}% of what you paid`);
		expect(page).toContain(`${SELL_GEM_CREDIT_CENTS} cents of credits per gem`);
	});

	test("daily rotation: shelves, stock, limits and repeats", () => {
		const { rarities } = SUPPLY_DROP_DEFAULTS;
		expect(supplyDailyDrop.schedule).toBe("* * * * *");
		expect(page).toContain("Every day at 00:00 UTC");
		expect(page).toContain(
			`${SUPPLY_DROP_DEFAULTS.minCount} to ${SUPPLY_DROP_DEFAULTS.maxCount} rare items`
		);
		expect(page).toContain(
			`${rarities.Uncommon.stock} units for Uncommon, down to ${rarities.Mythic.stock} for Mythic and rarer`
		);
		expect(page).toContain(
			`| ${SUPPLY_DROP_DEFAULTS.perPlayerLimit} order of each item per player, ${rarities.Uncommon.stock} to ${rarities.Mythic.stock} units by rarity |`
		);
		// The daily deals are the shop's.
		expect(SUPPLY_DROP_DEFAULTS.deals.enabled).toBe(false);
		expect(page).toContain("(/docs/economy/shop#daily-deals)");
		expect(page).toContain(
			`not picked again for ${SUPPLY_DROP_NO_REPEAT_DAYS} days`
		);
		for (const quality of ["Holy", "Divine", "Lost"] as const) {
			expect(rarities[quality].stock).toBe(rarities.Mythic.stock);
		}
	});

	test("no em dashes", () => {
		expect(page).not.toContain(String.fromCharCode(0x20_14));
	});
});
