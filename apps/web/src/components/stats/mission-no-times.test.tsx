import { expect, test } from "bun:test";
import type { MissionTimeMission } from "@hype/contracts/mission-times";
import { renderToStaticMarkup } from "react-dom/server";

import { NoTimes } from "./mission-no-times";

const mission = (times: Partial<MissionTimeMission>) =>
	({
		bestSeconds: null,
		exact: [],
		extendedBestSeconds: null,
		extendedX1000BestSeconds: null,
		id: "mvm_x_reaper",
		x1000BestSeconds: null,
		...times,
	}) as MissionTimeMission;

const page = (times: Partial<MissionTimeMission>, invalid = false) =>
	renderToStaticMarkup(
		<NoTimes invalid={invalid} mission={mission(times)}>
			Nobody yet.
		</NoTimes>
	);

test("an empty board leads to the times the mission has", () => {
	const html = page({ bestSeconds: 670 });
	expect(html).toContain("Nobody yet.");
	expect(html).toContain("The best time on this mission is 11:10.");
	// The plain address: the page opens with a difficulty that has times.
	expect(html).toContain('href="/leaderboards/missions/mvm_x_reaper"');
	expect(page({ x1000BestSeconds: 312 })).toContain("is 5:12 (x1000).");
	expect(page({ bestSeconds: 670 }, true)).toContain("mvm_x_reaper?invalid=1");
});

test("a mission nobody has a time on only says so", () => {
	expect(page({})).toBe("Nobody yet.");
});
