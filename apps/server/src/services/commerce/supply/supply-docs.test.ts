// The player docs page of the Supply Store quotes the server's rules: this
// pins the numbers, so the page and the code change together.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	SUPPLY_LINGER_MS,
	SUPPLY_MAX_DELIVERY_HOURS,
	SUPPLY_PREVIEW_MS,
} from "@hype/contracts/supply-limits";

import { supplyDelivery } from "../../../jobs/supply-delivery";
import { SELL_RATE } from "../../inventory/catalog";
import { SELL_GEM_CREDIT_CENTS } from "../constants";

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

	test("buy-back of supply goods", () => {
		expect(page).toContain(`at most ${SELL_RATE * 100}% of what you paid`);
		expect(page).toContain(`${SELL_GEM_CREDIT_CENTS} cents of credits per gem`);
	});

	test("no em dashes", () => {
		expect(page).not.toContain(String.fromCharCode(0x20_14));
	});
});
