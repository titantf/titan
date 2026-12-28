/// <reference types="bun" />
import { expect, test } from "bun:test";

import { SEASONS_HREF } from "@/config/leaderboard-pages";

import { LEADERBOARD_NAV } from "./leaderboard-nav";

test("Seasons, and no other board, is the lit tab at /leaderboards", () => {
	const lit = LEADERBOARD_NAV.filter((tab) => tab.alsoAt === "/leaderboards");
	expect(lit.map((tab) => tab.href)).toEqual([SEASONS_HREF]);
});
