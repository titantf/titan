// POST /server/anticheat-detections (#2911): one row and one alert per player
// and server, what staff read, who may send it, and that nobody is banned.
// Nothing reaches Discord: the feed is off in the tests.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { AnticheatDetectionModel, BanModel, mongoose } from "@hype/db";
import type { AnticheatDetectionsBody } from "@hype/game-contract";

import type { App } from "../../../app";
import { createSimServer } from "../testing/sim";
import { recordDetections } from "./anticheat-detections";
import { resetServerAdmin, setupServerAdmin } from "./testing";

let app: App;

beforeAll(async () => {
	app = await setupServerAdmin();
	await AnticheatDetectionModel.init();
}, 120_000);

beforeEach(async () => {
	await resetServerAdmin();
});

const HOUR = 3600;
const AT = 1_790_000_000;
const PATH = "/server/anticheat-detections";
const spikes = (count: number, lagging = 0) =>
	({ count, kind: "cmdnumSpike", lagging }) as const;

const report = (
	fields: Partial<AnticheatDetectionsBody> = {}
): AnticheatDetectionsBody => ({
	at: AT,
	kinds: [spikes(2, 1)],
	name: "[Ann](x)",
	steamId: "76561197960265729",
	...fields,
});

interface Embed {
	author: { name: string };
	description: string;
	url: string;
}

/** A server, and what it makes the bot post. */
function server() {
	const posted: Embed[] = [];
	const deps = {
		fetchImpl: (url: string, init: RequestInit) => {
			if (init.method === "POST" && url.endsWith("/messages")) {
				posted.push(...JSON.parse(String(init.body)).embeds);
			}
			return Promise.resolve(Response.json({ id: "42", type: 0 }));
		},
		target: {
			channelId: "943456789012345678",
			kind: "bot" as const,
			token: "t",
		},
	};
	const seenBy = { _id: new mongoose.Types.ObjectId().toString(), name: "a" };
	return {
		posted,
		send: (fields?: Partial<AnticheatDetectionsBody>) =>
			recordDetections(seenBy as never, report(fields), deps),
	};
}

describe("recordDetections", () => {
	test("repeats are one row and one alert", async () => {
		const { posted, send } = server();
		expect(await send()).toBe("told");
		expect(await send({ at: AT + HOUR, kinds: [spikes(3)] })).toBe("known");
		const rows = await AnticheatDetectionModel.find().lean();
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			counts: { cmdnumSpike: 5 },
			lagging: { cmdnumSpike: 1 },
			lastAt: new Date((AT + HOUR) * 1000),
			userId: null,
		});
		expect(posted).toHaveLength(1);
		expect(posted[0]?.author.name).toBe("a");
		// No titan.tf account: the staff page of the Steam account (#6454).
		expect(posted[0]?.url).toEndWith("/admin/users/steam/76561197960265729");
		expect(posted[0]?.description).toContain(
			"Command number jump: 2 (1 with a bad connection)"
		);
		expect(posted[0]?.description).toContain("Nobody was banned");
		expect(posted[0]?.description).not.toContain("[Ann](x)");
		expect(await BanModel.countDocuments()).toBe(0);
	});

	test("the same report again is not counted twice", async () => {
		const { posted, send } = server();
		await send();
		expect(await send()).toBe("known");
		const row = await AnticheatDetectionModel.findOne().lean();
		expect(row?.counts).toEqual({ cmdnumSpike: 2 } as never);
		expect(posted).toHaveLength(1);
	});

	test("another kind is news, and so is the next day", async () => {
		const { posted, send } = server();
		await send();
		const aim = { count: 1, kind: "silentAim", lagging: 0 } as const;
		expect(await send({ at: AT + 60, kinds: [aim] })).toBe("told");
		expect(posted[1]?.description).toContain("Silent aim: 1");
		expect(await AnticheatDetectionModel.countDocuments()).toBe(1);
		expect(await send({ at: AT + 24 * HOUR })).toBe("told");
		expect(await AnticheatDetectionModel.countDocuments()).toBe(2);
		expect(posted).toHaveLength(3);
	});
});

describe("the route", () => {
	test("503 when staff cannot be told, and the row is kept", async () => {
		const sim = await createSimServer(app, { trust: "official" });
		expect((await sim.request("POST", PATH, report())).status).toBe(503);
		expect((await sim.request("POST", PATH, report())).status).toBe(503);
		const row = await AnticheatDetectionModel.findOne().lean();
		expect(row).toMatchObject({ alerted: [], counts: { cmdnumSpike: 2 } });
	});

	test("refuses a kind it does not know, and a kind sent twice", async () => {
		const sim = await createSimServer(app, { trust: "official" });
		const wrong = { ...report(), kinds: [{ ...spikes(1), kind: "x" }] };
		expect((await sim.request("POST", PATH, wrong)).status).toBe(400);
		const twice = report({ kinds: [spikes(1), spikes(1)] });
		expect((await sim.request("POST", PATH, twice)).status).toBe(400);
	});

	test("official servers only", async () => {
		const sim = await createSimServer(app, { trust: "community" });
		expect((await sim.request("POST", PATH, report())).status).toBe(403);
		expect(await AnticheatDetectionModel.countDocuments()).toBe(0);
	});
});
