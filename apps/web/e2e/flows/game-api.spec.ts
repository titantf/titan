// Game API staff page on the seeded demo (`sections/game.ts`): two servers
// speak the Game API v1 — the official MvM #1 and the community Dodgeball
// server — with installs, open sessions and applied events.
import { expect, test } from "@playwright/test";

import { openSession } from "./helpers";

interface RegistryServer {
	_id: string;
	address: string;
}

test("game API: staff see the demo servers' sync status and event audit", async ({
	browser,
}) => {
	const { api, monitor, page } = await openSession(browser, "admin");
	const registry = await api.get<{ items: RegistryServer[] }>(
		"/api/servers/admin/registry"
	);
	const mvm = registry.body.items.find(
		(s) => s.address === "sg1.demo.titan.tf:27015"
	);
	const dodgeball = registry.body.items.find(
		(s) => s.address === "us1.demo.titan.tf:27015"
	);
	test.skip(!(mvm && dodgeball), "no seeded game servers — reseed");
	if (!(mvm && dodgeball)) {
		return;
	}
	const sync = await api.get<{
		installs: { pluginVersion: string }[];
		openSessions: number;
		trust: string;
	}>(`/api/game/v1/admin/servers/${mvm._id}/sync`);
	expect(sync.status).toBe(200);
	expect(sync.body.trust).toBe("official");
	expect(sync.body.installs.length).toBeGreaterThan(0);
	const community = await api.get<{ trust: string }>(
		`/api/game/v1/admin/servers/${dodgeball._id}/sync`
	);
	expect(community.body.trust).toBe("community");
	const events = await api.get<{ items: { status: string; type: string }[] }>(
		`/api/game/v1/admin/events?serverId=${mvm._id}`
	);
	expect(events.body.items.map((e) => e.type)).toContain("session.start");
	expect(events.body.items.every((e) => e.status === "applied")).toBe(true);

	const res = await page.goto("/admin/servers/game-api");
	expect(res?.status()).toBe(200);
	await expect(page.getByRole("heading", { name: "Game API" })).toBeVisible();
	// The event audit lists the seeded batches (all servers by default).
	await expect(page.getByText("session.start").first()).toBeVisible();
	await page.waitForLoadState("load");
	expect(monitor.hydration).toEqual([]);
	expect(monitor.consoleErrors).toEqual([]);
});

test("game API: a user cannot open the staff page or its API", async ({
	browser,
}) => {
	const { api, page } = await openSession(browser, "user");
	const res = await page.goto("/admin/servers/game-api");
	expect(res?.status()).toBe(404);
	expect((await api.get("/api/game/v1/admin/events")).status).toBe(403);
});
