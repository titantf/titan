// GET /admin/maps/feedback (#421): one map's feedback for moderators and up,
// newest first, a cursor page at a time.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type { MapFeedbackPage } from "@hype/contracts/maps-admin";

import {
	buildApp,
	connect,
	db,
	disconnect,
	errorCode,
	freshData,
	PLAYER_STEAM,
	send,
} from "./maps-commands.testing";

const { MapFeedbackModel } = db;
const mod = buildApp("mod");
const PATH = "/admin/maps/feedback";

beforeAll(connect, 60_000);
beforeEach(freshData);
afterAll(disconnect);

const row = (mapName: string, text: string, minute: number) => ({
	at: new Date(Date.UTC(2026, 11, 22, 12, minute)),
	mapName,
	server: "Titan #1",
	steamId: PLAYER_STEAM,
	text,
});

describe("map feedback list", () => {
	test("one map's messages, newest first, in pages", async () => {
		await MapFeedbackModel.create([
			row("cp_badlands", "first", 1),
			row("cp_badlands", "second", 2),
			row("cp_badlands", "third", 3),
			row("pl_upward", "other map", 4),
		]);
		const res = await send(mod, "GET", `${PATH}?map=CP_Badlands&limit=2`);
		expect(res.status).toBe(200);
		const page = (await res.json()) as MapFeedbackPage;
		expect(page.items.map((i) => i.text)).toEqual(["third", "second"]);
		expect(page.items[0]).toMatchObject({
			at: "2026-12-22T12:03:00.000Z",
			player: { name: "Requester", steamId: PLAYER_STEAM },
			server: "Titan #1",
		});
		const next = await send(
			mod,
			"GET",
			`${PATH}?map=cp_badlands&limit=2&cursor=${page.nextCursor}`
		);
		const rest = (await next.json()) as MapFeedbackPage;
		expect(rest.items.map((i) => i.text)).toEqual(["first"]);
		expect(rest.nextCursor).toBeNull();
	});

	test("players are refused; a broken cursor is an error", async () => {
		const player = buildApp("user");
		expect((await send(player, "GET", `${PATH}?map=cp_badlands`)).status).toBe(
			403
		);
		const bad = await send(mod, "GET", `${PATH}?map=cp_badlands&cursor=nope`);
		expect(bad.status).toBe(400);
		expect(await errorCode(bad)).toBe("INVALID_CURSOR");
	});
});
