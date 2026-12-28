import { describe, expect, test } from "bun:test";

import { playerLinks } from "./player-links";

const ID = "64b7f0c2a1b2c3d4e5f60718";
const STEAM_ID = "76561198000000001";
const PLAYER = { id: ID, steamId: STEAM_ID };

const paths = (role: string) => playerLinks(PLAYER, role).map((l) => l.href);

describe("links from a player's staff page to their records (#1702)", () => {
	test("every link is filtered to this player", () => {
		for (const href of paths("root")) {
			expect(href.includes(ID) || href.includes(STEAM_ID)).toBe(true);
		}
	});

	test("the kinds of records the page lists each have a page", () => {
		const all = paths("root");
		for (const page of [
			`/admin/commerce/ledger/${ID}`,
			`/admin/commerce/orders/${ID}`,
			`/admin/logs?actor=${ID}`,
			`/admin/support/servers?q=${STEAM_ID}`,
			`/admin/support/tickets?status=all&user=${ID}`,
			`/admin/trade-bot/problem-trades?user=${ID}&view=reversed`,
			`/admin/trade-bot/received-items?pq=${STEAM_ID}`,
			`/admin/trade-bot?q=${STEAM_ID}`,
			`/admin/reports?reporter=${ID}&status=all`,
			`/bans?steamId=${STEAM_ID}`,
			`/u/${STEAM_ID}/inventory#profile-tabs`,
		]) {
			expect(all).toContain(page);
		}
	});

	test("a moderator gets no link to a page for admins or owners", () => {
		const closed = [
			"/admin/commerce",
			"/admin/logs",
			"/admin/subscribers",
			"/admin/supply",
			"/admin/support/servers",
			"/admin/trade-bot",
		];
		const mod = paths("mod");
		expect(mod.length).toBeGreaterThan(0);
		for (const start of closed) {
			expect(mod.some((href) => href.startsWith(start))).toBe(false);
		}
		expect(paths("admin").some((h) => h.includes("support/servers"))).toBe(
			false
		);
	});

	test("without a SteamID only the links by user id are left", () => {
		const links = playerLinks({ id: ID, steamId: null }, "root");
		expect(links.length).toBeGreaterThan(0);
		expect(links.every((l) => l.href.includes(ID))).toBe(true);
	});
});
