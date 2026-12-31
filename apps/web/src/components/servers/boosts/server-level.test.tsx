/// <reference types="bun" />
// The level of a server (#6311) on the Boosts page and the server page: the
// level it has is marked, and each kind of server lists its own perks.
import { expect, test } from "bun:test";
import {
	type ServerBoostMark,
	serverBoostLevel,
	serverBoostPerks,
} from "@hype/contracts/server-boosts-rules";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { server } from "../server-fixtures";
import { BoostMark } from "./boost-badge";
import { ServerBoostPanel } from "./server-boost-panel";
import { LevelLadder, ServerLevel } from "./server-level";

const CURRENT = 'aria-current="step"';

const mark = (boosts: number): ServerBoostMark => ({
	boosts,
	level: serverBoostLevel(boosts),
	mode: "play",
	players: [],
	xpEndsAt: new Date(Date.now() + 3_600_000).toISOString(),
});
/** The part of the marked level, "" when none is. */
const currentLevel = (html: string) => {
	const [, after = ""] = html.split(CURRENT);
	return after.split("</ul>")[0] ?? "";
};

test("the list marks the level a server has, and only that one", () => {
	const html = renderWithSwitches(<LevelLadder level={2} mode="play" />, null);
	expect(html.split(CURRENT)).toHaveLength(2);
	expect(currentLevel(html)).toContain("Level 2");
	expect(currentLevel(html)).toContain("Now");
	expect(
		renderWithSwitches(<LevelLadder level={0} mode="play" />, null)
	).not.toContain(CURRENT);
});

test("each kind of server lists the perks that work on it", () => {
	for (const mode of ["dodgeball", "idle", "play"] as const) {
		const html = renderWithSwitches(
			<LevelLadder level={1} mode={mode} />,
			null
		);
		for (const level of [1, 2, 3] as const) {
			for (const perk of serverBoostPerks(level, mode)) {
				expect(html).toContain(perk);
			}
		}
		expect(html.includes("supply drop")).toBe(mode === "play");
		expect(html.includes("farm time")).toBe(mode === "idle");
	}
});

test("a server that lost a boost has the lower level and what is missing", () => {
	const at = (boosts: number) =>
		renderWithSwitches(
			<ServerLevel
				boosts={boosts}
				level={serverBoostLevel(boosts)}
				mode="play"
			/>,
			null
		);
	expect(at(4)).toContain("Level 2");
	expect(at(4)).toContain("4 more boosts for Level 3");
	expect(at(3)).toContain("Level 1");
	expect(at(3)).toContain("1 more boost for Level 2");
});

test("the server page has the levels with and without a boost", () => {
	const page = (boost: ServerBoostMark | null) =>
		renderWithSwitches(
			<ServerBoostPanel server={server(1, { boost })} />,
			null
		);
	expect(currentLevel(page(mark(8)))).toContain("Level 3");
	expect(page(mark(8))).toContain("The highest level");
	const none = page(null);
	expect(none).toContain("No level yet");
	expect(none).toContain("1 boost for Level 1");
	expect(none).toContain("Nobody boosts this server now.");
	expect(none).not.toContain(CURRENT);
});

test("an idle server without a boost lists the perks of an idle server", () => {
	const html = renderWithSwitches(
		<ServerBoostPanel server={server(1, { boost: null, tags: ["idle"] })} />,
		null
	);
	expect(html).toContain("farm time");
	expect(html).not.toContain("supply drop");
});

test("the small mark on the home page has the level and the XP", () => {
	const html = renderWithSwitches(<BoostMark boost={mark(4)} />, null);
	expect(html).toContain('aria-label="Level 2 +25% XP. Boosted by ');
});
