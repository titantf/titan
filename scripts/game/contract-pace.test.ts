// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once
// The in-game contract estimate (titan-contracts/format.sp) follows the same
// rules as the website's (`PACE_RULES` in packages/contracts/src/
// contract-time.ts): no estimate under 5% done or 2 minutes in, every task
// weighs the same, and the time still needed counts from now. Source pins:
// there is no SourcePawn VM in CI.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { PACE_RULES } from "../../packages/contracts/src/contract-time";

const DIR = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting/titan-contracts"
);
const format = readFileSync(join(DIR, "format.sp"), "utf8");
const offers = readFileSync(join(DIR, "offers.sp"), "utf8");

const define = (name: string) =>
	Number(new RegExp(`#define ${name} ([\\d.]+)`, "u").exec(format)?.[1]);

describe("in-game contract estimate", () => {
	test("uses the website's thresholds", () => {
		expect(define("PACE_MIN_FRACTION")).toBe(PACE_RULES.minFraction);
		expect(define("PACE_MIN_SECONDS")).toBe(PACE_RULES.minMeasuredSeconds);
	});

	test("counts from now, never from the accept time, and says when it is behind", () => {
		const expected = format.slice(format.indexOf("void Format_Expected"));
		expect(expected).toContain("now + toFinish");
		expect(expected).not.toContain("acceptedAt +");
		expect(expected).toContain("Behind pace");
	});

	test("every task weighs the same", () => {
		expect(format).toContain("float Format_FractionDone(int client)");
		expect(format).toContain("sum / float(count)");
	});

	test("the offer menu states the due time, not a made-up window", () => {
		expect(offers).not.toMatch(/timeLimit \/ 3/u);
		expect(offers).toContain("Due %s if taken now");
	});
});
