// Auto cross-server chat (titantf/titan#813): which public lines a game
// server's `crossChat` sends to every server, and which stay local.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	BanModel,
	ChatMessageModel,
	FeatureFlagModel,
	GameServerModel,
	mongoose,
	RateLimitModel,
} from "@hype/db";
import type { AdminLogAction } from "@hype/game-contract";

import type { App } from "../../../app";
import {
	isNetworkGagged,
	markNetworkGag,
	NETWORK_GAG_MS,
	type NetworkGagChange,
	networkGagChange,
} from "../../chat/network-gags";
import { clearFlagsCache, setFlag } from "../../core/flags";
import { createSimServer } from "../testing/sim";
import {
	CROSS_CHAT_MAX,
	CROSS_CHAT_STALE_MS,
	isCrossChatLine,
} from "./cross-chat";
import {
	A,
	B,
	C,
	getJson,
	resetPlayersChat,
	setupPlayersChat,
} from "./testing";

let app: App;

beforeAll(async () => {
	app = await setupPlayersChat();
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	await Promise.all([
		FeatureFlagModel.deleteMany({}),
		RateLimitModel.deleteMany({}),
	]);
	clearFlagsCache();
});

const GAG: NetworkGagChange = { marks: ["gag"], on: true };

/** Every stored line by message: whether it went to every server. */
async function globalByMessage(): Promise<Record<string, boolean>> {
	const rows = await ChatMessageModel.find({}, { global: 1, message: 1 })
		.sort({ _id: 1 })
		.lean<{ global?: boolean; message: string }[]>();
	return Object.fromEntries(rows.map((r) => [r.message, r.global === true]));
}

describe("auto cross-server chat (#813)", () => {
	test("team chat, commands and lines that waited too long stay local", () => {
		const now = new Date();
		const line = { message: "hi", occurredAt: now, teamOnly: false };
		expect(isCrossChatLine(line, now)).toBe(true);
		expect(isCrossChatLine({ ...line, message: "gg! 1/2" }, now)).toBe(true);
		expect(isCrossChatLine({ ...line, teamOnly: true }, now)).toBe(false);
		for (const message of ["!fov 110", "/fov 110", " !rtv"]) {
			expect(isCrossChatLine({ ...line, message }, now)).toBe(false);
		}
		const late = new Date(now.getTime() + CROSS_CHAT_STALE_MS);
		expect(isCrossChatLine(line, late)).toBe(true);
		expect(isCrossChatLine(line, new Date(late.getTime() + 1))).toBe(false);
	});

	test("a gag or mute on one server holds on the others until it is taken back", async () => {
		const after = async (...actions: AdminLogAction[]) => {
			await RateLimitModel.deleteMany({});
			for (const action of actions) {
				const change = networkGagChange(action);
				if (change) {
					// biome-ignore lint/performance/noAwaitInLoops: staff actions in order
					await markNetworkGag(A, change);
				}
			}
			return await isNetworkGagged(A);
		};
		expect(await after()).toBe(false);
		expect(await after("gag")).toBe(true);
		expect(await isNetworkGagged(B)).toBe(false);
		const later = new Date(Date.now() + NETWORK_GAG_MS + 1000);
		expect(await isNetworkGagged(A, later)).toBe(false);
		expect(await after("mute")).toBe(true);
		expect(await after("silence")).toBe(true);
		expect(await after("gag", "ungag")).toBe(false);
		expect(await after("mute", "unmute")).toBe(false);
		expect(await after("silence", "unsilence")).toBe(false);
		// Taking back one of the two leaves the other.
		expect(await after("silence", "ungag")).toBe(true);
		expect(await after("gag", "unmute")).toBe(true);
		expect(await after("kick")).toBe(false);
		expect(networkGagChange(null)).toBe(null);
	});

	test("public lines go everywhere; team chat, commands and the flag off stay local", async () => {
		const sim = await createSimServer(app, { name: "Titan.TF | One" });
		sim.connect(A, "Alpha");
		await sim.flush();
		const say = (message: string, extra: { teamOnly?: boolean } = {}) =>
			sim.emit("chat.message", A, {
				crossChat: true,
				message,
				styled: `x : ${message}`,
				...extra,
			});
		say("to everyone");
		say("my team", { teamOnly: true });
		say("!command");
		sim.emit("chat.message", A, { message: "old plugin" });
		await sim.flush();
		await setFlag("crossServerChat", false, new mongoose.Types.ObjectId());
		say("flag off");
		// The flag is about the automatic relay: `!gc` still works.
		sim.emit("chat.message", A, { global: true, message: "by hand" });
		await sim.flush();
		expect(await globalByMessage()).toEqual({
			"!command": false,
			"by hand": true,
			"flag off": false,
			"my team": false,
			"old plugin": false,
			"to everyone": true,
		});
	});

	test("a line that waited over a minute is kept, not sent on", async () => {
		const sim = await createSimServer(app, { name: "Titan.TF | One" });
		sim.clockOffset = -(CROSS_CHAT_STALE_MS / 1000 + 5);
		sim.connect(A, "Alpha");
		sim.emit("chat.message", A, { global: true, message: "late" });
		sim.emit("chat.message", A, { crossChat: true, message: "late too" });
		sim.clockOffset = 0;
		sim.emit("chat.message", A, { global: true, message: "now" });
		await sim.flush();
		expect(await globalByMessage()).toEqual({
			late: false,
			"late too": false,
			now: true,
		});
	});

	test("bans and gags of any server also stop the lines, `!gc` included", async () => {
		const one = await createSimServer(app, { name: "Titan.TF | One" });
		const two = await createSimServer(app, { name: "Titan.TF | Two" });
		one.connect(A, "Staff");
		two.connect(B, "Bravo");
		two.connect(C, "Charlie");
		await Promise.all([one.flush(), two.flush()]);
		const staff = async (action: "gag" | "ungag") => {
			one.emit("admin.log", A, {
				action,
				kind: "action",
				message: `${action} on Bravo`,
				targetSteamId: B,
			});
			await one.flush();
		};
		const say = async (steamId: string, message: string) => {
			two.emit("chat.message", steamId, { crossChat: true, message });
			two.emit("chat.message", steamId, {
				global: true,
				message: `gc ${message}`,
			});
			await two.flush();
		};
		await staff("gag");
		await say(B, "gagged");
		await staff("ungag");
		await say(B, "free again");
		await BanModel.create({ permanent: true, reason: "test", steamId: C });
		await say(C, "banned");
		expect(await globalByMessage()).toEqual({
			banned: false,
			"free again": true,
			gagged: false,
			"gc banned": false,
			"gc free again": true,
			"gc gagged": false,
		});
	});

	test("another server gets the line once, its own server never", async () => {
		const one = await createSimServer(app, {
			name: "Titan.TF [EU] | Machine Attacks",
		});
		// The tag's place code is the registry's (default "SEA"), not the hostname's.
		await GameServerModel.updateOne(
			{ _id: one.serverId },
			{ $set: { region: "EU" } }
		);
		const two = await createSimServer(app, { name: "Titan.TF | Two" });
		one.connect(A, "Alpha");
		two.connect(B, "Bravo");
		await Promise.all([one.flush(), two.flush()]);
		interface Page {
			items: { message: string; serverName: string; styled: string }[];
			nextCursor: string;
		}
		const listen = async (sim: typeof one, after?: string, wait = 0) =>
			(
				await getJson<Page>(
					sim,
					`/chat/messages${after ? `?after=${after}&wait=${wait}` : ""}`
				)
			).body;
		const [startOne, startTwo] = await Promise.all([listen(one), listen(two)]);
		one.emit("chat.message", A, {
			crossChat: true,
			message: "hi all",
			styled: "\u0007B8383BAlpha\u0007FFFFFF : hi all",
		});
		await one.flush();
		const heard = await listen(two, startTwo.nextCursor, 5);
		expect(heard.items).toHaveLength(1);
		expect(heard.items[0]).toMatchObject({
			message: "hi all",
			serverName: "EU - Machine Attacks",
			styled: "\u0007B8383BAlpha\u0007FFFFFF : hi all",
		});
		expect((await listen(two, heard.nextCursor, 1)).items).toEqual([]);
		expect((await listen(one, startOne.nextCursor, 1)).items).toEqual([]);
	});

	test("a server that was away gets every line it missed, page after page", async () => {
		const sim = await createSimServer(app, { name: "Titan.TF | Five" });
		interface Page {
			items: { message: string }[];
			nextCursor: string;
		}
		const listen = async (query: string) =>
			(await getJson<Page>(sim, `/chat/messages${query}`)).body;
		const start = (await listen("")).nextCursor;
		const sent = ["one", "two", "three", "four", "five"];
		for (const message of sent) {
			// biome-ignore lint/performance/noAwaitInLoops: lines in order
			await ChatMessageModel.create({
				channel: "192.0.2.9:27015",
				global: true,
				message,
				serverName: "Elsewhere",
				steamId: C,
			});
		}
		// The live hub has them all before the catch-up starts.
		let live = start;
		let heard = 0;
		for (let i = 0; i < 10 && heard < sent.length; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each call continues from the last cursor
			const page = await listen(`?after=${live}&wait=2`);
			heard += page.items.length;
			live = page.nextCursor;
		}
		expect(heard).toBe(sent.length);
		// Only the line's id: the hub cannot replay, as after an API restart.
		let [after] = start.split(".");
		const missed: string[] = [];
		for (let i = 0; i < 3; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each call continues from the last cursor
			const page = await listen(`?after=${after}&limit=2`);
			missed.push(...page.items.map((line) => line.message));
			after = page.nextCursor;
		}
		expect(missed).toEqual(sent);
	});

	test("website lines of a gagged player reach no game server", async () => {
		const sim = await createSimServer(app, { name: "Titan.TF | Six" });
		interface Page {
			items: { message: string }[];
			nextCursor: string;
		}
		const listen = async (query: string) =>
			(await getJson<Page>(sim, `/chat/messages${query}`)).body;
		const start = (await listen("")).nextCursor;
		await markNetworkGag(B, GAG);
		for (const [steamId, message] of [
			[B, "gagged"],
			[C, "free"],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: lines in order
			await ChatMessageModel.create({
				channel: "global",
				global: true,
				message,
				serverName: "Global",
				steamId,
				web: true,
			});
		}
		let live = start;
		const heard: string[] = [];
		for (let i = 0; i < 5 && !heard.includes("free"); i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each call continues from the last cursor
			const page = await listen(`?after=${live}&wait=5`);
			heard.push(...page.items.map((line) => line.message));
			live = page.nextCursor;
		}
		expect(heard).toEqual(["free"]);
		// Only the line's id: read from the database, as after an API restart.
		const [after] = start.split(".");
		const missed = await listen(`?after=${after}&limit=5`);
		expect(missed.items.map((line) => line.message)).toEqual(["free"]);
	});

	test("a marked player is heard again when the gag is over", async () => {
		const sim = await createSimServer(app, { name: "Titan.TF | Four" });
		sim.connect(B, "Bravo");
		await sim.flush();
		await markNetworkGag(B, GAG, new Date(Date.now() - NETWORK_GAG_MS - 1000));
		sim.emit("chat.message", B, { crossChat: true, message: "over" });
		await sim.flush();
		expect(await globalByMessage()).toEqual({ over: true });
	});

	test("a player over the cap is heard on their own server only", async () => {
		const sim = await createSimServer(app, { name: "Titan.TF | Two" });
		sim.connect(A, "Alpha");
		await sim.flush();
		for (let i = 0; i < CROSS_CHAT_MAX + 2; i += 1) {
			sim.emit(
				"chat.message",
				A,
				{ crossChat: true, message: `line ${i}` },
				{ immediate: true }
			);
		}
		await sim.flush();
		const lines = Object.values(await globalByMessage());
		expect(lines).toHaveLength(CROSS_CHAT_MAX + 2);
		expect(lines.filter(Boolean)).toHaveLength(CROSS_CHAT_MAX);
	});
});
