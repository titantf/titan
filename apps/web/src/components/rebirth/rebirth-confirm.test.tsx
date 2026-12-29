/// <reference types="bun" />

// The rebirth window (#4587): what it says for one, some and all of the
// rebirths the XP pays for, before the player confirms.
import { describe, expect, test } from "bun:test";
import type { RebirthPlan, RebirthStatus } from "@hype/contracts/rebirth";
import { planRebirth } from "@hype/contracts/rebirth-plan";
import { renderToStaticMarkup } from "react-dom/server";

import { RebirthChoice } from "./rebirth-confirm";
import { SAMPLE_REBIRTH_DONE, SAMPLE_REBIRTH_READY } from "./sample-rebirth";

const TAGS = /<[^>]*>/g;
const noop = () => undefined;

const html = (status: RebirthStatus, times: number) =>
	renderToStaticMarkup(
		<RebirthChoice
			onTimes={noop}
			pending={false}
			plan={planRebirth(status.count, status.xp, times) as RebirthPlan}
			status={status}
			times={times}
		/>
	);
const words = (status: RebirthStatus, times: number) =>
	html(status, times).replace(TAGS, " ").replace(/\s+/g, " ");

describe("the rebirth window", () => {
	test("the sample's plan is the real one", () => {
		const { count, plan, xp } = SAMPLE_REBIRTH_READY;
		expect(planRebirth(count, xp)).toEqual(plan);
		expect(planRebirth(SAMPLE_REBIRTH_DONE.count, SAMPLE_REBIRTH_DONE.xp)).toBe(
			null
		);
	});

	test("one of four: its own level, XP, boost and chest", () => {
		const said = words(SAMPLE_REBIRTH_READY, 1);
		expect(said).toContain("Your XP pays for 4");
		expect(said).toContain("1,073");
		expect(said).toContain("1x to 1.5x");
		expect(said).toContain("Legendary chests 1 ");
		expect(html(SAMPLE_REBIRTH_READY, 1)).toContain('value="1"');
	});

	test("all four", () => {
		const said = words(SAMPLE_REBIRTH_READY, 4);
		expect(said).toContain("245");
		expect(said).toContain("1x to 3x");
		expect(said).toContain("Legendary chests 4 ");
		expect(html(SAMPLE_REBIRTH_READY, 4)).toContain('value="4"');
	});
});
