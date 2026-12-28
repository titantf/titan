/// <reference types="bun" />
/**
 * The season's banner is the largest thing on a phone's first screen. In one
 * piece with the board, the rewards and the badges it showed only when the
 * last byte of the page was here (#3119), so these come in a Suspense of their
 * own and the page itself waits for none of their data.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROUTE = join(import.meta.dir, "../../app/(site)/leaderboards/seasons");
const SOURCE = readFileSync(join(ROUTE, "page.tsx"), "utf8");
const PAGE = SOURCE.slice(SOURCE.indexOf("export default async function"));

describe("the seasons page", () => {
	test("shows the banner before the Suspense of everything under it", () => {
		const banner = PAGE.indexOf("<SeasonHero");
		const rest = PAGE.indexOf("<Suspense");
		expect(banner).toBeGreaterThan(-1);
		expect(rest).toBeGreaterThan(banner);
		expect(PAGE.indexOf("<SeasonBoard\n")).toBeGreaterThan(rest);
	});

	test("sends the banner in the first HTML, not a loading screen", () => {
		for (const dir of [ROUTE, join(ROUTE, ".."), join(ROUTE, "../..")]) {
			expect(existsSync(join(dir, "loading.tsx"))).toBe(false);
		}
	});

	test("does not wait for the parts under the banner", () => {
		for (const part of [
			"/leaderboard`",
			"/countries`",
			"viewerReads(",
			"<SeasonPodium",
			"<SeasonTable",
			"<SeasonRewards",
			"<SeasonBadges",
		]) {
			expect(SOURCE).toContain(part);
			expect(PAGE).not.toContain(part);
		}
	});
});
