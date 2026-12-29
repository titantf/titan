/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { CLIMB_TEAMS, climbClassSchema } from "@hype/contracts/climb";
import { renderToStaticMarkup } from "react-dom/server";

import { classTitle } from "@/components/tf2/classes";
import { OverPanel, ReadyPanel } from "./panels";

const ALL = climbClassSchema.options;
const LOOK = { cls: "pyro", team: "blu" } as const;
const nothing = () => undefined;
const BUTTON = /<button[^>]*>/g;
const STAGE_LINE = /<p class="([^"]*)" role="status">Setting up the map</;
const LABEL = /<dt[^>]*>([^<]+)<\/dt>/g;

const start = renderToStaticMarkup(
	<ReadyPanel
		bestToday={0}
		blocked={null}
		day={1}
		loading={null}
		look={LOOK}
		onLook={nothing}
		onStart={nothing}
		starting={null}
	/>
);
const over = (mode: "daily" | "free") =>
	renderToStaticMarkup(
		<OverPanel
			best={{ all: 12, today: 12 }}
			day={1}
			hud={{ coins: 3, death: "fall", floor: 9 }}
			loading={null}
			look={LOOK}
			mode={mode}
			onLook={nothing}
			onStart={nothing}
			save={null}
			starting={null}
		/>
	);
const result = over("daily");

/** The names of the class buttons, and of the one that is pressed. */
function classes(html: string) {
	const buttons = html.match(BUTTON) ?? [];
	const named = ALL.map((cls) => ({
		button: buttons.find((b) => b.includes(`aria-label="${classTitle(cls)}"`)),
		cls,
	}));
	return {
		on: named
			.filter(({ button }) => button?.includes('aria-pressed="true"'))
			.map(({ cls }) => cls),
		shown: named.filter(({ button }) => button).map(({ cls }) => cls),
	};
}

describe("changing class between runs (#514)", () => {
	for (const [name, html] of [
		["start", start],
		["result", result],
	] as const) {
		test(`the ${name} panel has all nine classes and both teams`, () => {
			expect(ALL).toHaveLength(9);
			expect(classes(html)).toEqual({ on: ["pyro"], shown: [...ALL] });
			for (const team of CLIMB_TEAMS) {
				expect(html).toContain(`>${team}</button>`);
			}
		});
	}

	test("the result still says how the run went and starts the next", () => {
		expect(result).toContain("Wrong way");
		expect(result).toContain("Go again");
		expect(result).toContain("Free climb");
		expect(result).toContain("Share");
	});
});

describe("the loading line of the 3D stage (#5074)", () => {
	const LINE = "Setting up the map";
	const panels = {
		result: (
			<OverPanel
				best={{ all: 12, today: 12 }}
				day={1}
				hud={{ coins: 3, death: "fall", floor: 9 }}
				loading={LINE}
				look={LOOK}
				mode="daily"
				onLook={nothing}
				onStart={nothing}
				save={null}
				starting={null}
			/>
		),
		start: (
			<ReadyPanel
				bestToday={0}
				blocked={null}
				day={1}
				loading={LINE}
				look={LOOK}
				onLook={nothing}
				onStart={nothing}
				starting={null}
			/>
		),
	};
	for (const [name, panel] of Object.entries(panels)) {
		test(`the ${name} panel says it itself up to the pill's width`, () => {
			const [, line = ""] = renderToStaticMarkup(panel).match(STAGE_LINE) ?? [];
			// climb-game.tsx shows its pill from `xl`, off the panel's words.
			expect(line).toContain("xl:hidden");
			expect(line).not.toContain("sm:hidden");
		});
	}
});

describe("the numbers of a result", () => {
	const labels = (html: string) =>
		[...html.matchAll(LABEL)].map(([, label]) => label);

	test("a daily climb has the best of the day and of all time", () => {
		expect(labels(over("daily"))).toEqual(["Coins", "Best today", "All time"]);
	});

	test("a free climb shows its one best once", () => {
		expect(labels(over("free"))).toEqual(["Coins", "Best"]);
	});
});
