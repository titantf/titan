// POST /server/staff-alert: what staff read, who may send it, and that one
// alert is one post. Nothing reaches Discord: the feed is off in the tests.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { GameAlertModel, GameServerModel, mongoose } from "@hype/db";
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

const idOf = (id: string) => new mongoose.Types.ObjectId(id);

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

	test("a TF2 update that does not install has its own title", () => {
		const message = staffAlertMessage("a", { ...alert, kind: "updateFailed" });
		const [embed] = message.embeds as Embed[];
		expect(embed?.title).toBe("A TF2 update does not install");
	});

	test("a stalled MvM wave names the server and the cause (#3159)", () => {
		const message = staffAlertMessage("Titan.TF | MvM", {
			...alert,
			kind: "mvmStalled",
			log: [],
			message: STALLED,
		});
		const [embed] = message.embeds as Embed[];
		expect(embed?.author.name).toBe("Titan.TF | MvM");
		expect(embed?.title).toBe("MvM robots not spawning");
		expect(embed?.description).toContain("no robot spawned for 180 s");
		expect(embed?.description).toContain("restart the server");
	});

	test("log lines cut inside an emoji lose all of it", () => {
		const end = "a".repeat(1499);
		const message = staffAlertMessage("a", {
			...alert,
			log: [`😀${end}`],
			message: "x",
		});
		const [embed] = message.embeds as Embed[];
		expect(embed?.description).toBe(`x\n\`\`\`\n${end}\n\`\`\``);
	});

	test("no log lines, no code block", () => {
		const message = staffAlertMessage("a", { ...alert, log: [] });
		const [embed] = message.embeds as Embed[];
		expect(embed?.description).not.toContain("```");
	});
});

const STALLED =
	"no robot spawned for 180 s in wave 3 of 7 on bigrock (advanced1)";

/** A Discord that takes every post, and what was posted. */
function discord() {
	const posts: string[] = [];
	return {
		deps: {
			fetchImpl: (url: string, init: RequestInit) => {
				if (init.method === "POST" && url.endsWith("/messages")) {
					posts.push(String(init.body));
				}
				return Promise.resolve(Response.json({ id: "42", type: 0 }));
			},
			target: {
				channelId: "943456789012345678",
				kind: "bot" as const,
				token: "t",
			},
		},
		posts,
	};
}

describe("alerts of the plugins, without the admin capability (#3159)", () => {
	const stalled: StaffAlertBody = {
		...alert,
		kind: "mvmStalled",
		log: [],
		message: STALLED,
	};
	/** Like the live servers: official, with a list of its own that leaves `admin` out. */
	const liveServer = async () => {
		const sim = await createSimServer(app, { trust: "official" });
		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ $set: { capabilities: ["session", "progress"] } }
		);
		return sim;
	};
	const openAlerts = () =>
		GameAlertModel.find({ kind: "mvmStalled", resolvedAt: null }).lean<
			{ data?: { joins?: number; lastReason?: string } }[]
		>();

	test("one post per incident, and it opens the server's alert", async () => {
		const sim = await liveServer();
		const server = { _id: idOf(sim.serverId), name: "Titan.TF | MvM" };
		const { deps, posts } = discord();
		expect(await postStaffAlert(server, stalled, deps)).toBe("sent");
		// Another wave of the same incident, minutes later: the open alert counts it.
		const again = { ...stalled, at: stalled.at + 300 };
		expect(await postStaffAlert(server, again, deps)).toBe("duplicate");
		expect(posts).toHaveLength(1);
		const open = await openAlerts();
		expect(open).toHaveLength(1);
		expect(open[0]?.data?.joins).toBe(2);
		expect(open[0]?.data?.lastReason).toBe(STALLED);
	});

	test("a new incident after a quiet half hour is a new post", async () => {
		const sim = await createSimServer(app, { trust: "official" });
		const server = { _id: idOf(sim.serverId), name: "a" };
		const { deps, posts } = discord();
		await postStaffAlert(server, stalled, deps);
		await GameAlertModel.updateMany(
			{ kind: "mvmStalled" },
			{ $set: { "data.lastAt": new Date(Date.now() - 2 * 3_600_000) } }
		);
		expect(await postStaffAlert(server, stalled, deps)).toBe("sent");
		expect(posts).toHaveLength(2);
		expect(await openAlerts()).toHaveLength(1);
	});

	test("no address reaches Discord", async () => {
		const sim = await createSimServer(app, { trust: "official" });
		const { deps, posts } = discord();
		await postStaffAlert(
			{ _id: idOf(sim.serverId), name: "a" },
			{
				...stalled,
				log: ['Client "pyro" connected (203.0.113.9:27005).'],
				message: "no answer from 203.0.113.9",
			},
			deps
		);
		expect(posts[0]).not.toContain("203.0.113.9");
		expect(posts[0]).toContain("connected ([address]:27005)");
	});

	test("the route takes it from an official server that may not send staff events", async () => {
		const sim = await liveServer();
		const res = await sim.request("POST", "/server/staff-alert", stalled);
		// The feed is off in the tests: read and kept, but nowhere to post.
		expect(res.status).toBe(503);
		expect(await openAlerts()).toHaveLength(1);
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
		const server = {
			_id: idOf("6765a1b2c3d4e5f601234567"),
			name: "a",
		};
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
