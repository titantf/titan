/// <reference types="bun" />
// The festive marker on a hub card and the Santa Hat progress line (#482):
// the marker shows on a contract of the running season only, the line links
// to the Loadout's look and says when the hat is earned.
import { describe, expect, test } from "bun:test";
import {
	CHRISTMAS_2026,
	type FlairItem,
	findFlairItem,
} from "@hype/contracts/flair-catalog";
import { renderToStaticMarkup } from "react-dom/server";

import { ContractCard } from "./contract-card";
import { FestiveMark, FestiveProgressView } from "./festive-progress";
import { BLANK, task } from "./sample-parts";
import type { HubActions, HubContract } from "./types";

const SANTA = "hat-santa-2026";
const IN_SEASON = Date.UTC(2026, 11, 20, 12);
const santa = findFlairItem(SANTA) as FlairItem;
const FESTIVE = /festive/i;

const ACTIONS: HubActions = {
	onClaim: () => undefined,
	onDrop: () => undefined,
	onPin: () => undefined,
	onReport: () => undefined,
	onTake: () => Promise.resolve(null),
	pending: [],
};

const contract = (season?: string): HubContract => ({
	...BLANK,
	id: "run-1",
	kind: "job",
	name: "Snow Patrol",
	...(season ? { season } : {}),
	tasks: [task("kill", 1, 5)],
});

const card = (c: HubContract, nowMs = IN_SEASON) =>
	renderToStaticMarkup(
		<ContractCard actions={ACTIONS} contract={c} nowMs={nowMs} viewer={null} />
	);

describe("FestiveMark", () => {
	test("a Christmas contract in the season is marked festive", () => {
		const html = renderToStaticMarkup(
			<FestiveMark contract={{ season: CHRISTMAS_2026.id }} nowMs={IN_SEASON} />
		);
		expect(html).toContain("Festive");
		expect(html).toContain("counts toward Santa Hat 2026");
	});

	test("the card carries the marker only in the season", () => {
		expect(card(contract(CHRISTMAS_2026.id))).toContain("data-festive");
		expect(card(contract(CHRISTMAS_2026.id), CHRISTMAS_2026.until)).not.toMatch(
			FESTIVE
		);
		expect(card(contract())).not.toMatch(FESTIVE);
	});
});

describe("FestiveProgressView", () => {
	const view = (done: number, owned: string[] = []) =>
		renderToStaticMarkup(
			<FestiveProgressView
				mine={{
					owned,
					seasonProgress: [{ done, itemId: SANTA, need: 5, open: true }],
				}}
				reward={santa}
			/>
		);

	test("n of 5 toward the hat, linking to the Loadout's look", () => {
		const html = view(2);
		expect(html).toContain("2 of 5 festive contracts toward Santa Hat 2026");
		expect(html).toContain('href="/loadout?tab=site#look"');
		expect(html).not.toContain("target=");
		expect(html).not.toContain("aria-live");
	});

	test("shows the reward on an avatar beside the text (#1506)", () => {
		expect(view(2)).toContain("flair-avatar");
		expect(view(5)).toContain("flair-avatar");
	});

	test("5 of 5 says it is earned", () => {
		expect(view(5)).toContain(
			"Santa Hat 2026 earned: 5 of 5 festive contracts done"
		);
		expect(view(1, [SANTA])).toContain('data-festive-progress="earned"');
	});

	test("nothing before the Flair read answers", () => {
		expect(
			renderToStaticMarkup(
				<FestiveProgressView mine={undefined} reward={santa} />
			)
		).toBe("");
	});
});
