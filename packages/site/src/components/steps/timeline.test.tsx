/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { levelsAt } from "@hype/contracts/steps";
import { renderToStaticMarkup } from "react-dom/server";

import { Timeline } from "./timeline";

const html = (have: number) => {
	const { lead, levels } = levelsAt([10, 25, 50], have);
	return renderToStaticMarkup(
		<Timeline
			label="Weekly playtime"
			lead={lead}
			stops={levels.map((level, i) => ({
				...level,
				id: String(i),
				under: `Reward ${i + 1}`,
			}))}
		/>
	);
};

describe("Timeline", () => {
	test("each stage is read out with its place and state", () => {
		expect(html(20)).toContain("Stage 1 of 3, done, you are here.");
		expect(html(20)).toContain("Stage 2 of 3, not started.");
		expect(html(20)).toContain("Reward 3");
	});

	test("one stage is the current one, until all are done", () => {
		expect(html(20).match(/aria-current="step"/g)).toHaveLength(1);
		expect(html(60)).not.toContain("aria-current");
		expect(html(60).match(/data-state="done"/g)).toHaveLength(3);
	});
});
