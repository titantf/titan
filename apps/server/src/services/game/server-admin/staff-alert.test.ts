// POST /server/staff-alert: what staff read, who may send it, and that one
// alert is one post. Nothing reaches Discord: the feed is off in the tests.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { StaffAlertBody } from "@hype/game-contract";

import type { App } from "../../../app";
import { createSimServer } from "../testing/sim";
import { postStaffAlert, staffAlertMessage } from "./staff-alert";
import { resetServerAdmin, setupServerAdmin } from "./testing";

let app: App;

beforeAll(async () => {
	app = await setupServerAdmin();
}, 120_000);

beforeEach(async () => {
	await resetServerAdmin();
});

const alert: StaffAlertBody = {
	at: 1_790_000_000,
	kind: "stacOff",
	log: ["sv_cheats set to 1! Aborting!", "```@everyone <- a player's name"],
	message: "titan-test-1: StAC unloaded. Load it: sm plugins load stac",
};

interface Embed {
	author: { name: string };
	description: string;
	title: string;
}

describe("the message", () => {
	test("names the server and keeps log lines inside the code block", () => {
		const message = staffAlertMessage("titan.tf test", alert);
		const [embed] = message.embeds as Embed[];
		expect(message.allowed_mentions).toEqual({ parse: [] });
		expect(embed?.title).toBe("StAC anti-cheat is OFF");
		expect(embed?.author.name).toBe("titan.tf test");
		expect(embed?.description).toContain("titan-test-1");
		expect(embed?.description).toContain("sv_cheats set to 1");
		expect(embed?.description.split("```")).toHaveLength(3);
	});

	test("a nearly full disk has its own title", () => {
		const message = staffAlertMessage("a", { ...alert, kind: "diskFull" });
		const [embed] = message.embeds as Embed[];
		expect(embed?.title).toBe("The disk of a game server is nearly full");
	});

	test("no log lines, no code block", () => {
		const message = staffAlertMessage("a", { ...alert, log: [] });
		const [embed] = message.embeds as Embed[];
		expect(embed?.description).not.toContain("```");
	});
});

describe("sending", () => {
	test("as the bot, once for the same kind and time", async () => {
		const urls: string[] = [];
		const deps = {
			fetchImpl: (url: string, init: RequestInit) => {
				urls.push(`${init.method} ${url.split("/").at(-1)}`);
				return Promise.resolve(Response.json({ id: "42", type: 0 }));
			},
			target: {
				channelId: "943456789012345678",
				kind: "bot" as const,
				token: "t",
			},
		};
		const server = { _id: "6765a1b2c3d4e5f601234567", name: "a" };
		expect(await postStaffAlert(server, alert, deps)).toBe("sent");
		expect(await postStaffAlert(server, alert, deps)).toBe("duplicate");
		expect(urls.filter((u) => u === "POST messages")).toHaveLength(1);
	});

	test("503 when there is nowhere to post, so the server's script knows", async () => {
		const sim = await createSimServer(app, { trust: "official" });
		const res = await sim.request("POST", "/server/staff-alert", alert);
		expect(res.status).toBe(503);
		const bad = { ...alert, kind: "other" };
		const refused = await sim.request("POST", "/server/staff-alert", bad);
		expect(refused.status).toBe(400);
	});

	test("official servers only", async () => {
		const sim = await createSimServer(app, { trust: "community" });
		const res = await sim.request("POST", "/server/staff-alert", alert);
		expect(res.status).toBe(403);
	});
});
