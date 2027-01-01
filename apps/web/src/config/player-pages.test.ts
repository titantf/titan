import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

import {
	PLAYER_TABS,
	playerPages,
	playerTabPath,
	steamAccountPath,
} from "./player-pages";

const ID = "64b7f0c2a1b2c3d4e5f60718";
const ROUTES = join(import.meta.dir, "../app/(admin)/admin/users/[id]");

describe("the tabs of a player's staff page (#1702)", () => {
	test("the overview keeps the old address", () => {
		expect(playerTabPath(ID, "overview")).toBe(`/admin/users/${ID}`);
		expect(playerTabPath(ID, "economy")).toBe(`/admin/users/${ID}/economy`);
	});

	test("every tab has an address and a title of its own", () => {
		const pages = Object.values(playerPages(ID));
		expect(pages).toHaveLength(PLAYER_TABS.length);
		expect(new Set(pages.map((p) => p.path)).size).toBe(pages.length);
		expect(new Set(pages.map((p) => p.title)).size).toBe(pages.length);
	});

	test("every address has a page, so a reload or a shared link opens it", () => {
		for (const tab of PLAYER_TABS) {
			const folder = tab === "overview" ? ROUTES : join(ROUTES, tab);
			expect(existsSync(join(folder, "page.tsx"))).toBe(true);
		}
	});

	test("a Steam account without a player has a page too (#6454)", () => {
		expect(steamAccountPath("7")).toBe("/admin/users/steam/7");
		const page = join(ROUTES, "../steam/[steamId]/page.tsx");
		expect(existsSync(page)).toBe(true);
	});
});
