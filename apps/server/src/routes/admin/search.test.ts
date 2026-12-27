// GET /api/admin/search (#1126): who may ask, which groups each role gets,
// and that reports, issues, applications, sponsorship, map and Titanium requests,
// server orders and other tickets each land in one group.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AdminSearchResult } from "@hype/contracts/admin-search";

import {
	type Cast,
	call,
	db,
	getJson,
	oid,
	setUpCast,
	type TestUser,
	tearDown,
} from "../../testing/staff-content-harness";

let cast: Cast;

const search = (q: string, user: TestUser) =>
	getJson<AdminSearchResult>(
		`/api/admin/search?q=${encodeURIComponent(q)}`,
		user
	);

const kinds = (result: AdminSearchResult) => result.groups.map((g) => g.kind);

const group = (result: AdminSearchResult, kind: string) =>
	result.groups.find((g) => g.kind === kind)?.items ?? [];

beforeAll(async () => {
	cast = await setUpCast();
	const ticket = (
		number: number,
		category: string,
		subject: string,
		extra = {}
	) => ({
		category,
		number,
		subject,
		userId: oid(cast.alice.id),
		...extra,
	});
	await db.SupportTicketModel.create([
		ticket(9101, "General", "Wobbly question"),
		// The old ticket of report 9102, kept by the copy (#1629): not found twice.
		ticket(9102, "Player Report", "Wobbly aimbot"),
		// An application with a copy, and one that has none yet.
		ticket(9106, "Hero Application", "Hero Application (Zippy)"),
		ticket(9107, "Admin Application", "Admin Application (Zippy)"),
		// A server order with a copy, and a Titanium request that has none yet.
		ticket(9110, "Sponsor Order", "Quibble order"),
		ticket(9111, "Request for Titanium Item", "Quibble hat"),
	]);
	await db.SponsorOrderThreadModel.create([
		ticket(9110, "Sponsor Order", "Quibble order"),
	]);
	await db.TitaniumRequestModel.create([
		ticket(9112, "Request for Titanium Item", "Quibble medal"),
	]);
	await db.MapRequestThreadModel.create([
		ticket(9113, "Map Request (Map Addition)", "mvm_quibble"),
	]);
	await db.ApplicationThreadModel.create([
		ticket(9106, "Hero Application", "Hero Application (Zippy)", {
			status: 0,
		}),
	]);
	await db.SponsorshipThreadModel.create([
		ticket(9108, "Sponsorship Request", "YouTube Sponsorship (zippy.tv)"),
	]);
	await db.PlayerReportModel.create([
		ticket(9102, "Player Report", "Wobbly aimbot"),
	]);
	await db.BugReportModel.create([
		ticket(9103, "Website Bug", "Wobbly button", {
			github: { issue: 4242, url: "https://github.com/example/repo/issues/1" },
		}),
		ticket(9105, "Map Exploit", "Wobbly fence", {
			bug: { area: "map-exploits" },
		}),
	]);
	// The two ways the catalogue keeps a picture: the old one and titan's own.
	const hat = { price: 100, quality: "Common", type: "Miscellaneous" };
	await db.StoreItemModel.create([
		{ ...hat, image: "assets/images/items/hat.png", name: "Quokka Hat" },
		{ ...hat, image: "art/items/quokka.webp", name: "Quokka Mask" },
	]);
});
afterAll(tearDown);

describe("GET /api/admin/search", () => {
	test("staff only", async () => {
		expect((await call("GET", "/api/admin/search?q=al")).status).toBe(401);
		expect(
			(await call("GET", "/api/admin/search?q=al", cast.alice)).status
		).toBe(403);
	});

	test("orders are for admins, players for every staff member", async () => {
		const mod = await search(cast.alice.steamId, cast.mod);
		expect(group(mod, "players")).toMatchObject([
			{ id: cast.alice.id, steamId: cast.alice.steamId },
		]);
		expect(kinds(mod)).not.toContain("orders");
		const admin = await search(cast.alice.steamId, cast.admin);
		expect(group(admin, "orders")[0]?.href).toBe(
			`/admin/commerce/orders/${cast.alice.id}`
		);
	});

	test("an item comes with the address of its picture", async () => {
		const found = await search("quokka", cast.admin);
		expect(
			group(found, "items")
				.map((item) => item.image)
				.sort()
		).toEqual(["/art/items/quokka.webp", "/assets/images/items/hat.png"]);
	});

	test("a ticket is a report, an issue or a plain ticket, never two", async () => {
		const found = await search("wobbly", cast.mod);
		expect(kinds(found)).toEqual(["tickets", "reports", "issues"]);
		const hrefs = (kind: string) => group(found, kind).map((t) => t.href);
		expect(hrefs("tickets")).toEqual(["/admin/support/tickets/9101"]);
		expect(hrefs("reports")).toEqual(["/admin/reports/9102"]);
		expect(hrefs("issues")).toEqual([
			"/admin/bug-reports/9105",
			"/admin/bug-reports/9103",
		]);
	});

	test("an application is found once, copied or not, and so is a sponsorship", async () => {
		const found = await search("zippy", cast.mod);
		expect(kinds(found)).toEqual(["applications", "sponsorships"]);
		expect(
			group(found, "applications").map(({ href, sub }) => ({ href, sub }))
		).toEqual([
			{ href: "/admin/support/tickets/9107", sub: "#9107 · Open" },
			{ href: "/admin/support/tickets/9106", sub: "#9106 · Closed" },
		]);
		expect(group(found, "sponsorships").map((s) => s.href)).toEqual([
			"/admin/support/tickets/9108",
		]);
	});

	test("orders, Titanium and map requests are found once, copied or not", async () => {
		const found = await search("quibble", cast.mod);
		expect(kinds(found)).toEqual(["serverOrders", "titanium", "mapRequests"]);
		const hrefs = (kind: string) => group(found, kind).map((t) => t.href);
		expect(hrefs("serverOrders")).toEqual(["/admin/support/tickets/9110"]);
		expect(hrefs("titanium")).toEqual([
			"/admin/support/tickets/9112",
			"/admin/support/tickets/9111",
		]);
		expect(hrefs("mapRequests")).toEqual(["/admin/support/tickets/9113"]);
	});

	test("an issue is found by its GitHub number and its ticket number", async () => {
		const [byIssue, byTicket] = await Promise.all([
			search("#4242", cast.mod),
			search("9103", cast.mod),
		]);
		for (const found of [byIssue, byTicket]) {
			expect(group(found, "issues")[0]).toMatchObject({
				href: "/admin/bug-reports/9103",
				title: "Wobbly button",
			});
		}
		expect(group(byIssue, "issues")[0]?.sub).toContain("GitHub #4242");
	});

	test("a player's reports come with the player", async () => {
		const found = await search(cast.alice.steamId, cast.mod);
		expect(group(found, "reports").map((r) => r.title)).toEqual([
			"Wobbly aimbot",
		]);
	});
});
