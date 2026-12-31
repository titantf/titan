// The Workshop contracts page (apps/fumadocs/content/docs/progression/player-contracts.mdx)
// quotes every limit the server enforces; each number is compared with the
// shared rules (packages/contracts player-contract-rules) and the contract fee
// constants, so the page cannot drift. Pure: no database. (docs-parity.test.ts
// holds the other pages.)
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ITEM_REWARD_LIMITS as I } from "@hype/contracts/item-reward-limits";
import {
	PLAYER_CONTRACT_GOALS as G,
	PLAYER_CONTRACT_LIMITS as L,
} from "@hype/contracts/player-contracts";
import { CONTRACT_FEES } from "@hype/game-contract";

const page = readFileSync(
	join(
		import.meta.dir,
		"../../fumadocs/content/docs/progression/player-contracts.mdx"
	),
	"utf8"
);

const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US")}`;
const days = (n: number) => `${n} days`;

describe("Workshop contract docs quote the server's limits", () => {
	test("gates", () => {
		expect(page).toContain(
			`| Post a contract | **level ${L.authorMinLevel}** or higher | at least **${days(L.authorMinAccountDays)}** |`
		);
		expect(page).toContain(
			`| Take a contract | **level ${L.completerMinLevel}** or higher | at least **${days(L.completerMinAccountDays)}** |`
		);
	});

	test("money", () => {
		expect(page).toContain(
			`from **${usd(L.rewardMinCents)} to ${usd(L.rewardMaxCents)}** per completion`
		);
		expect(page).toContain(`**${L.slotsMin} to ${L.slotsMax} completions**`);
		expect(page).toContain(`is at most **${usd(L.poolMaxCents)}**`);
		expect(page).toContain(
			`**${L.feePercent}% of the pool, at least ${usd(L.feeMinCents)}**`
		);
		expect(page).toContain(`at most **${L.maxOpenPerAuthor} open contracts**`);
		expect(page).toContain(
			`fund at most **${usd(L.dailyFundedMaxCents)}** of contracts per day (UTC)`
		);
	});

	test("item rewards", () => {
		expect(page).toContain(`up to **${I.kindsMax} different items**`);
		expect(page).toContain(`up to **${I.quantityMax} of one item** per player`);
		expect(page).toContain(`At most **${I.heldMax} items** can be held`);
	});

	test("objectives", () => {
		expect(page).toContain(`**${L.tasksMin} to ${L.tasksMax} tasks**`);
		expect(page).toContain(
			`goal of at least **${G.count.min.toLocaleString("en-US")}**`
		);
		expect(page).toContain(
			`goal of at least **${G.amount.min.toLocaleString("en-US")}**`
		);
	});

	test("time limits and review", () => {
		expect(page).toContain(
			`**${L.durationMinDays} to ${L.durationMaxDays} days**`
		);
		expect(L.runLimitMinHours).toBe(1);
		expect(L.runLimitMaxHours).toBe(72);
		expect(page).toContain("from **1 hour to 3 days**");
		expect(CONTRACT_FEES.overdueGraceSeconds as number).toBe(2 * 86_400);
		expect(page).toContain("still open 2 days after its deadline");
		expect(page).toContain(
			`paid to its player by itself **${L.autoClaimDays} days** after`
		);
		expect(page).toContain(`within **${L.reviewTimeoutHours} hours**`);
		expect(page).toContain(
			`Once **${L.trustedApprovedCount}** of your contracts went live and none was`
		);
		expect(page).toContain(`in the last **${L.trustedTakedownFreeDays} days**`);
	});

	test("fair play", () => {
		expect(page).toContain(
			`at most **${L.payoutsPerCompleterPerAuthor} times per author** in any **${days(L.payoutWindowDays)}**`
		);
		expect(page).toContain("**one run per contract**");
	});
});
